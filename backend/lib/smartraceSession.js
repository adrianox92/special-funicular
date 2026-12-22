'use strict';

/**
 * Lógica pura de la integración SmartRace (Data Interface): normalizar eventos,
 * decidir cuándo abrir/cerrar sesiones, agrupar vueltas por mando y construir el
 * cuerpo para insertVehicleTimingFromSyncBody. Sin acceso a BD para poder testearla.
 *
 * Formato SmartRace: { time: <ms epoch>, event_type: "ui.lap_update", event_data: { ... } }
 */

const { formatSecondsToLapTime } = require('./timingUtils');

/** Minutos sin eventos tras los que una sesión abierta se cierra sola. */
const SESSION_IDLE_TIMEOUT_MS = 15 * 60 * 1000;
/** Tras event.change_status → ended, cuánto se espera a event.end antes de cerrar. */
const SESSION_CLOSING_GRACE_MS = 2 * 60 * 1000;
/** Vueltas por debajo de este valor se descartan (cruces dobles, falsos contactos). */
const MIN_LAP_MS = 500;
/** Vueltas por encima se descartan (coche parado, salida de pista larga). */
const MAX_LAP_MS = 10 * 60 * 1000;

const KNOWN_EVENT_TYPES = new Set([
  'ui.lap_update',
  'event.start',
  'event.end',
  'event.change_status',
  'util.set_active_track',
  'ui.reset',
  'ui.remove_car_from_session',
]);

function toInt(v) {
  if (v == null || v === '') return null;
  const n = typeof v === 'number' ? v : parseInt(String(v), 10);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

function cleanText(v, max = 120) {
  if (v == null) return null;
  const s = String(v).trim();
  return s ? s.slice(0, max) : null;
}

/**
 * Valida y normaliza un evento recibido.
 * @param {unknown} raw
 * @param {number} [nowMs]
 * @returns {{ ok: true, event: { event_type: string, event_time_ms: number, controller_id: string, lap: number, event_data: object } } | { ok: false, error: string }}
 */
function normalizeSmartRaceEvent(raw, nowMs = Date.now()) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Se esperaba un objeto JSON' };
  }
  const eventType = cleanText(raw.event_type, 80);
  if (!eventType || !/^[a-z0-9_.]+$/i.test(eventType)) {
    return { ok: false, error: 'event_type requerido' };
  }
  let timeMs = toInt(raw.time);
  // Algunos clientes envían segundos: si parece epoch en segundos, pasarlo a ms.
  if (timeMs != null && timeMs > 0 && timeMs < 100000000000) timeMs *= 1000;
  if (timeMs == null || timeMs <= 0) timeMs = nowMs;

  const data = raw.event_data && typeof raw.event_data === 'object' && !Array.isArray(raw.event_data)
    ? raw.event_data
    : {};
  const controller = data.controller_id != null ? String(data.controller_id).trim().slice(0, 20) : '';
  const lap = eventType === 'ui.lap_update' ? toInt(data.lap) ?? 0 : 0;

  return {
    ok: true,
    event: {
      event_type: eventType,
      event_time_ms: timeMs,
      controller_id: controller,
      lap,
      event_data: data,
    },
  };
}

/**
 * Tipo de sesión de SmartRace → session_type de SlotDatabase.
 * race → HEAT; qualifying, training, practice o vacío → TRAINING.
 * @param {string|null|undefined} type
 */
function mapSessionType(type) {
  const t = String(type || '').trim().toLowerCase();
  if (t === 'race' || t === 'rennen' || t === 'carrera') return 'HEAT';
  return 'TRAINING';
}

/** @param {object} data */
function laptimeMsFromLapData(data) {
  const raw = toInt(data && data.laptime_raw);
  if (raw != null && raw > 0) return raw;
  // Respaldo: laptime formateado "m:ss.mmm" o "ss.mmm"
  const s = data && data.laptime != null ? String(data.laptime).trim() : '';
  if (!s) return null;
  let sec = null;
  if (s.includes(':')) {
    const [m, rest] = s.split(':');
    const mm = parseInt(m, 10);
    const ss = parseFloat(String(rest).replace(',', '.'));
    if (Number.isFinite(mm) && Number.isFinite(ss)) sec = mm * 60 + ss;
  } else {
    const n = parseFloat(s.replace(',', '.'));
    if (Number.isFinite(n)) sec = n;
  }
  return sec != null && sec > 0 ? Math.round(sec * 1000) : null;
}

/**
 * Identidad estable del coche en SmartRace: car_data.id si existe, si no el nombre.
 * @param {object} data event_data de ui.lap_update
 * @param {string} controllerId
 */
function externalCarIdentity(data, controllerId) {
  const car = (data && data.car_data) || {};
  const id = car.id != null && String(car.id).trim() !== '' ? `id:${String(car.id).trim()}` : null;
  const name = cleanText(car.name, 120);
  return {
    external_car_id: (id || (name ? `name:${name.toLowerCase()}` : `controller:${controllerId || '?'}`)).slice(0, 160),
    external_name: name,
  };
}

/**
 * Agrupa los eventos ui.lap_update de una sesión por mando.
 * Vueltas únicas por (mando, número de vuelta); si se repite, gana la primera recibida.
 * @param {Array<{ controller_id: string, lap: number, event_time_ms: number, payload: object }>} lapEvents
 * @param {{ removedControllers?: string[] }} [opts]
 */
function buildCarsFromLapEvents(lapEvents, opts = {}) {
  const removed = new Set((opts.removedControllers || []).map(String));
  /** @type {Map<string, any>} */
  const byController = new Map();
  const sorted = [...(lapEvents || [])].sort(
    (a, b) => (a.event_time_ms - b.event_time_ms) || ((a.lap || 0) - (b.lap || 0)),
  );

  for (const ev of sorted) {
    const data = (ev.payload && ev.payload.event_data) || ev.event_data || {};
    const controllerId = String(ev.controller_id ?? data.controller_id ?? '').trim();
    if (!controllerId || removed.has(controllerId)) continue;
    const ms = laptimeMsFromLapData(data);
    if (ms == null || ms < MIN_LAP_MS || ms > MAX_LAP_MS) continue;

    let car = byController.get(controllerId);
    if (!car) {
      const identity = externalCarIdentity(data, controllerId);
      car = {
        controller_id: controllerId,
        external_car_id: identity.external_car_id,
        external_name: identity.external_name,
        driver_name: cleanText(data.driver_data && data.driver_data.name, 120),
        lapsByNumber: new Map(),
        nextLap: 1,
      };
      byController.set(controllerId, car);
    }
    if (!car.external_name) {
      const identity = externalCarIdentity(data, controllerId);
      if (identity.external_name) car.external_name = identity.external_name;
    }
    if (!car.driver_name) car.driver_name = cleanText(data.driver_data && data.driver_data.name, 120);

    const lapNo = toInt(ev.lap ?? data.lap) || car.nextLap;
    if (car.lapsByNumber.has(lapNo)) continue;
    car.lapsByNumber.set(lapNo, ms);
    car.nextLap = Math.max(car.nextLap, lapNo + 1);
  }

  return [...byController.values()]
    .map((car) => {
      const laps = [...car.lapsByNumber.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([lap, ms]) => ({ lap, ms }));
      const times = laps.map((l) => l.ms);
      const total = times.reduce((a, b) => a + b, 0);
      return {
        controller_id: car.controller_id,
        external_car_id: car.external_car_id,
        external_name: car.external_name,
        driver_name: car.driver_name,
        laps: laps.length,
        best_lap_ms: times.length ? Math.min(...times) : null,
        total_ms: total,
        lap_times: laps,
      };
    })
    .filter((c) => c.laps > 0)
    .sort((a, b) => (a.best_lap_ms ?? Infinity) - (b.best_lap_ms ?? Infinity));
}

/**
 * Cuerpo para insertVehicleTimingFromSyncBody (mismo contrato que POST /api/sync/timings).
 * @param {{ lap_times: Array<{ lap: number, ms: number }> }} car
 * @param {{ vehicleId: string, circuitId?: string|null, circuitName?: string|null, sessionType?: string|null, startedAt?: string|Date|null }} ctx
 */
function carToSyncBody(car, ctx) {
  const laps = (car.lap_times || []).filter((l) => l && l.ms > 0);
  if (!laps.length) throw new Error('El coche no tiene vueltas válidas');
  const secs = laps.map((l) => l.ms / 1000);
  const total = secs.reduce((a, b) => a + b, 0);
  const best = Math.min(...secs);
  const avg = total / secs.length;
  const started = ctx.startedAt ? new Date(ctx.startedAt) : new Date();
  const timingDate = Number.isNaN(started.getTime())
    ? new Date().toISOString().split('T')[0]
    : started.toISOString().split('T')[0];

  const body = {
    vehicle_id: ctx.vehicleId,
    best_lap_time: formatSecondsToLapTime(best),
    total_time: formatSecondsToLapTime(total),
    average_time: formatSecondsToLapTime(avg),
    laps: secs.length,
    best_lap_timestamp: Math.round(best * 1000) / 1000,
    total_time_timestamp: Math.round(total * 1000) / 1000,
    average_time_timestamp: Math.round(avg * 1000) / 1000,
    timing_date: timingDate,
    session_type: mapSessionType(ctx.sessionType),
    lap_times: laps.map((l, idx) => ({
      lap_number: idx + 1,
      time_seconds: l.ms / 1000,
      time_text: formatSecondsToLapTime(l.ms / 1000),
    })),
    recorded_from: 'smartrace',
  };
  if (ctx.circuitId) body.circuit_id = ctx.circuitId;
  else if (ctx.circuitName) body.circuit = ctx.circuitName;
  return body;
}

/**
 * Decide qué hacer con un evento dado el estado de la sesión abierta.
 * Devuelve una lista ordenada de acciones que el procesador aplica.
 *
 * @param {{ status: string, last_event_at_ms: number, lap_count: number, track_name: string|null } | null} open
 * @param {{ event_type: string, event_time_ms: number, event_data: object }} ev
 * @returns {Array<{ type: 'close', reason: string } | { type: 'open', sessionType: string } | { type: 'attach' } | { type: 'set_track', name: string|null } | { type: 'mark_closing' } | { type: 'set_result', sessionType: string|null, result: object|null } | { type: 'remove_controller', controllerId: string }>}
 */
function planEvent(open, ev) {
  const actions = [];
  let current = open;
  const closeCurrent = (reason) => {
    if (current) {
      actions.push({ type: 'close', reason });
      current = null;
    }
  };

  if (current && ev.event_time_ms - current.last_event_at_ms > SESSION_IDLE_TIMEOUT_MS) {
    closeCurrent('timeout');
  }
  const passiveForClosing = ev.event_type === 'event.end' || ev.event_type === 'event.change_status';
  if (current && current.status === 'closing' && !passiveForClosing) {
    closeCurrent('status_ended');
  }

  const data = ev.event_data || {};
  switch (ev.event_type) {
    case 'util.set_active_track': {
      const name = cleanText(data.name, 120);
      if (current && current.lap_count > 0 && name && current.track_name && name !== current.track_name) {
        closeCurrent('track_changed');
      }
      actions.push({ type: 'set_track', name });
      break;
    }
    case 'ui.reset':
      closeCurrent('reset');
      break;
    case 'event.start':
      closeCurrent('new_event');
      actions.push({ type: 'open', sessionType: cleanText(data.type, 40) || 'race' });
      actions.push({ type: 'attach' });
      break;
    case 'ui.lap_update':
      if (!current) actions.push({ type: 'open', sessionType: 'training' });
      actions.push({ type: 'attach' });
      break;
    case 'event.change_status': {
      const next = String(data.new || '').toLowerCase();
      if (current) {
        actions.push({ type: 'attach' });
        if (next === 'ended') actions.push({ type: 'mark_closing' });
      }
      break;
    }
    case 'event.end':
      if (current) {
        actions.push({ type: 'attach' });
        actions.push({
          type: 'set_result',
          sessionType: cleanText(data.type, 40),
          result: data.result && typeof data.result === 'object' ? data.result : null,
        });
        actions.push({ type: 'close', reason: 'event_end' });
      }
      break;
    case 'ui.remove_car_from_session':
      if (current && data.controller_id != null) {
        actions.push({ type: 'attach' });
        actions.push({ type: 'remove_controller', controllerId: String(data.controller_id) });
      }
      break;
    default:
      if (current) actions.push({ type: 'attach' });
  }
  return actions;
}

/**
 * ¿La sesión abierta debe cerrarse ya (sin esperar a otro evento)?
 * @param {{ status: string, last_event_at_ms: number, last_received_at_ms?: number }} session
 * @param {number} nowMs
 */
function shouldCloseStale(session, nowMs = Date.now()) {
  if (!session) return false;
  // Reloj del servidor (last_received_at), no el del dispositivo: un móvil con la hora
  // desajustada no debe cerrar sesiones antes de tiempo.
  const ref = session.last_received_at_ms ?? session.last_event_at_ms;
  const idle = nowMs - ref;
  if (session.status === 'closing') return idle > SESSION_CLOSING_GRACE_MS;
  if (session.status === 'open') return idle > SESSION_IDLE_TIMEOUT_MS;
  return false;
}

function normalizeWords(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

/**
 * Sugerencias del garaje para un coche de SmartRace (marca + modelo por coincidencia de palabras).
 * @param {{ external_name?: string|null }} car
 * @param {Array<{ id: string, manufacturer?: string|null, model?: string|null }>} vehicles
 * @param {number} [limit]
 * @returns {Array<{ vehicle_id: string, score: number }>}
 */
const SUGGESTION_RELATIVE_FLOOR = 0.6;

function suggestVehiclesForCar(car, vehicles, limit = 3) {
  const target = normalizeWords(car && car.external_name);
  if (!target.length) return [];
  const targetSet = new Set(target);
  const scored = [];
  for (const v of vehicles || []) {
    const manu = normalizeWords(v.manufacturer);
    const model = normalizeWords(v.model);
    const words = [...new Set([...manu, ...model])];
    if (!words.length) continue;
    let hits = 0;
    for (const w of words) {
      if (targetSet.has(w)) hits += 1;
      else if (w.length >= 3 && target.some((t) => t.length >= 3 && (t.startsWith(w) || w.startsWith(t)))) hits += 0.5;
    }
    if (hits <= 0) continue;
    const manuHit = manu.some((w) => targetSet.has(w)) ? 0.5 : 0;
    const score = hits / Math.max(words.length, target.length) + manuHit;
    scored.push({ vehicle_id: v.id, score: Math.round(score * 1000) / 1000 });
  }
  scored.sort((a, b) => b.score - a.score);
  if (!scored.length) return [];
  // Solo sugerencias cercanas a la mejor: evita proponer coches que solo
  // comparten palabras genéricas ("GT3", "Motorsport") con el de SmartRace.
  const floor = scored[0].score * SUGGESTION_RELATIVE_FLOOR;
  return scored.filter((s) => s.score >= floor).slice(0, limit);
}

module.exports = {
  SESSION_IDLE_TIMEOUT_MS,
  SESSION_CLOSING_GRACE_MS,
  MIN_LAP_MS,
  MAX_LAP_MS,
  KNOWN_EVENT_TYPES,
  normalizeSmartRaceEvent,
  mapSessionType,
  laptimeMsFromLapData,
  externalCarIdentity,
  buildCarsFromLapEvents,
  carToSyncBody,
  planEvent,
  shouldCloseStale,
  suggestVehiclesForCar,
};
