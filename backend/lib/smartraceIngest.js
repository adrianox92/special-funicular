'use strict';

/**
 * Integración SmartRace: guarda eventos crudos, los agrupa en sesiones y vuelca en
 * vehicle_timings los coches vinculados al garaje. La lógica pura vive en smartraceSession.js.
 *
 * Todo el trabajo por usuario pasa por una cola en memoria (serie) para que los eventos se
 * procesen en orden aunque SmartRace envíe varios a la vez.
 */

const {
  buildCarsFromLapEvents,
  carToSyncBody,
  planEvent,
  shouldCloseStale,
  SESSION_CLOSING_GRACE_MS,
} = require('./smartraceSession');
const { insertVehicleTimingFromSyncBody } = require('./vehicleTimingInsert');
const { findOrCreateCircuit } = require('./circuitResolver');

const SOURCE = 'smartrace';
const EVENTS_BATCH = 200;
const LAPS_PAGE = 1000;

/** @type {Map<string, Promise<unknown>>} */
const userQueues = new Map();

/**
 * Ejecuta fn en serie con el resto de trabajos del mismo usuario.
 * @template T
 * @param {string} userId
 * @param {() => Promise<T>} fn
 * @returns {Promise<T>}
 */
function runForUser(userId, fn) {
  const prev = userQueues.get(userId) || Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  const tail = next.catch(() => {});
  userQueues.set(userId, tail);
  tail.then(() => {
    if (userQueues.get(userId) === tail) userQueues.delete(userId);
  });
  return next;
}

function toMs(iso) {
  const t = iso ? new Date(iso).getTime() : NaN;
  return Number.isFinite(t) ? t : Date.now();
}

function sessionFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    user_id: row.user_id,
    status: row.status,
    type: row.type,
    track_name: row.track_name || null,
    circuit_id: row.circuit_id || null,
    lap_count: row.lap_count || 0,
    removed_controllers: Array.isArray(row.removed_controllers) ? row.removed_controllers : [],
    result: row.result || null,
    started_at: row.started_at,
    last_event_at_ms: toMs(row.last_event_at),
    last_received_at_ms: toMs(row.last_received_at || row.updated_at || row.last_event_at),
    dirty: false,
  };
}

/**
 * Guarda el evento normalizado. Duplicados (misma clave de idempotencia) se ignoran.
 * @param {import('@supabase/supabase-js').SupabaseClient} sb
 * @param {string} userId
 * @param {{ event_type: string, event_time_ms: number, controller_id: string, lap: number }} ev
 * @param {object} payload cuerpo original
 */
async function storeSmartRaceEvent(sb, userId, ev, payload) {
  const row = {
    user_id: userId,
    event_type: ev.event_type,
    event_time: new Date(ev.event_time_ms).toISOString(),
    event_time_ms: ev.event_time_ms,
    controller_id: ev.controller_id || '',
    lap: ev.lap || 0,
    payload,
  };
  const { data, error } = await sb
    .from('smartrace_events')
    .upsert([row], { onConflict: 'user_id,event_time_ms,event_type,controller_id,lap', ignoreDuplicates: true })
    .select('id');
  if (error) return { error, duplicate: false };
  return { error: null, duplicate: !data || data.length === 0 };
}

async function loadOpenSession(sb, userId) {
  const { data, error } = await sb
    .from('smartrace_sessions')
    .select('*')
    .eq('user_id', userId)
    .in('status', ['open', 'closing'])
    .order('started_at', { ascending: false })
    .limit(5);
  if (error) throw error;
  const rows = data || [];
  // Si por algún motivo quedaron varias abiertas, cerramos las antiguas.
  for (const extra of rows.slice(1)) {
    await closeSession(sb, sessionFromRow(extra), 'superseded');
  }
  return sessionFromRow(rows[0]);
}

async function loadLastTrack(sb, userId) {
  const { data } = await sb
    .from('integration_tokens')
    .select('last_track_name')
    .eq('user_id', userId)
    .eq('source', SOURCE)
    .is('revoked_at', null)
    .limit(1)
    .maybeSingle();
  return (data && data.last_track_name) || null;
}

async function saveSession(sb, session) {
  if (!session || !session.dirty) return;
  const { error } = await sb
    .from('smartrace_sessions')
    .update({
      status: session.status,
      type: session.type,
      track_name: session.track_name,
      lap_count: session.lap_count,
      removed_controllers: session.removed_controllers,
      result: session.result,
      last_event_at: new Date(session.last_event_at_ms).toISOString(),
      last_received_at: new Date(session.last_received_at_ms).toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', session.id);
  if (error) throw error;
  session.dirty = false;
}

async function flushEventMarks(sb, marks) {
  const bySession = new Map();
  for (const m of marks) {
    const key = m.sessionId || '';
    if (!bySession.has(key)) bySession.set(key, []);
    bySession.get(key).push(m.id);
  }
  const now = new Date().toISOString();
  for (const [sessionId, ids] of bySession) {
    for (let i = 0; i < ids.length; i += 100) {
      const { error } = await sb
        .from('smartrace_events')
        .update({ session_id: sessionId || null, processed_at: now })
        .in('id', ids.slice(i, i + 100));
      if (error) throw error;
    }
  }
  marks.length = 0;
}

async function fetchSessionLapEvents(sb, sessionId) {
  const out = [];
  for (let from = 0; ; from += LAPS_PAGE) {
    const { data, error } = await sb
      .from('smartrace_events')
      .select('controller_id, lap, event_time_ms, payload')
      .eq('session_id', sessionId)
      .eq('event_type', 'ui.lap_update')
      .order('event_time_ms', { ascending: true })
      .range(from, from + LAPS_PAGE - 1);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < LAPS_PAGE) break;
  }
  return out.map((r) => ({ ...r, event_time_ms: Number(r.event_time_ms) }));
}

/**
 * Importa un coche ya agrupado a vehicle_timings.
 * @returns {Promise<{ ok: boolean, timing?: object, error?: string }>}
 */
async function importCar(sb, userId, session, car, vehicleId) {
  if (car.vehicle_timing_id) return { ok: true };
  let body;
  try {
    body = carToSyncBody(
      { lap_times: car.lap_times },
      {
        vehicleId,
        circuitId: session.circuit_id,
        circuitName: session.circuit_id ? null : session.track_name,
        sessionType: session.type,
        startedAt: session.started_at,
      },
    );
  } catch (e) {
    await sb
      .from('smartrace_session_cars')
      .update({ status: 'error', error: e.message, updated_at: new Date().toISOString() })
      .eq('id', car.id);
    return { ok: false, error: e.message };
  }

  const result = await insertVehicleTimingFromSyncBody(sb, userId, body, { recordedFrom: SOURCE });
  if (!result.success) {
    const vehicleGone = result.status === 404;
    await sb
      .from('smartrace_session_cars')
      .update({
        status: vehicleGone ? 'pending' : 'error',
        vehicle_id: vehicleGone ? null : vehicleId,
        error: result.error,
        updated_at: new Date().toISOString(),
      })
      .eq('id', car.id);
    return { ok: false, error: result.error };
  }

  await sb
    .from('smartrace_session_cars')
    .update({
      status: 'imported',
      vehicle_id: vehicleId,
      vehicle_timing_id: result.finalTiming.id,
      error: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', car.id);

  try {
    // Carga perezosa: notifier arrastra dependencias de red (Discord/Telegram).
    const { sendTimingNotification } = require('./notifier');
    sendTimingNotification(userId, result.finalTiming, result.previousBestLapSeconds, sb).catch(() => {});
  } catch {
    // sin notificaciones
  }
  return { ok: true, timing: result.finalTiming };
}

async function refreshSessionStatus(sb, sessionId) {
  const { data: session } = await sb
    .from('smartrace_sessions')
    .select('id, status')
    .eq('id', sessionId)
    .maybeSingle();
  if (!session || ['open', 'closing', 'discarded', 'empty'].includes(session.status)) return session;
  const { data: cars } = await sb
    .from('smartrace_session_cars')
    .select('status')
    .eq('session_id', sessionId);
  const list = cars || [];
  const open = list.some((c) => c.status === 'pending' || c.status === 'error');
  const next = list.length === 0 ? 'empty' : open ? 'pending' : 'imported';
  if (next !== session.status) {
    await sb
      .from('smartrace_sessions')
      .update({ status: next, updated_at: new Date().toISOString() })
      .eq('id', sessionId);
  }
  return { ...session, status: next };
}

async function loadLinks(sb, userId, externalIds) {
  if (!externalIds.length) return new Map();
  const { data, error } = await sb
    .from('external_vehicle_links')
    .select('external_car_id, vehicle_id')
    .eq('user_id', userId)
    .eq('source', SOURCE)
    .in('external_car_id', externalIds);
  if (error) throw error;
  return new Map((data || []).map((l) => [l.external_car_id, l.vehicle_id]));
}

/**
 * Cierra una sesión: agrupa vueltas por mando, crea smartrace_session_cars y guarda
 * en vehicle_timings los coches con vínculo.
 */
async function closeSession(sb, session, reason) {
  if (!session) return null;
  const userId = session.user_id;
  const lapEvents = await fetchSessionLapEvents(sb, session.id);
  const cars = buildCarsFromLapEvents(lapEvents, { removedControllers: session.removed_controllers });
  const endedAt = new Date(session.last_event_at_ms).toISOString();

  if (!cars.length) {
    await sb
      .from('smartrace_sessions')
      .update({ status: 'empty', close_reason: reason, ended_at: endedAt, updated_at: new Date().toISOString() })
      .eq('id', session.id);
    return { status: 'empty', cars: [] };
  }

  let circuitId = session.circuit_id;
  if (!circuitId && session.track_name) {
    try {
      const { circuit } = await findOrCreateCircuit(sb, userId, session.track_name, { num_lanes: 1, lane_lengths: [] });
      circuitId = circuit ? circuit.id : null;
    } catch (e) {
      console.warn('[smartrace] no se pudo resolver el circuito', e.message);
    }
  }

  await sb
    .from('smartrace_sessions')
    .update({
      status: 'pending',
      close_reason: reason,
      ended_at: endedAt,
      circuit_id: circuitId,
      type: session.type,
      result: session.result,
      removed_controllers: session.removed_controllers,
      lap_count: session.lap_count,
      last_event_at: endedAt,
      updated_at: new Date().toISOString(),
    })
    .eq('id', session.id);

  const rows = cars.map((c) => ({
    session_id: session.id,
    user_id: userId,
    controller_id: c.controller_id,
    external_car_id: c.external_car_id,
    external_name: c.external_name,
    driver_name: c.driver_name,
    laps: c.laps,
    best_lap_ms: c.best_lap_ms,
    total_ms: c.total_ms,
    lap_times: c.lap_times,
    updated_at: new Date().toISOString(),
  }));
  const { data: savedCars, error: carsErr } = await sb
    .from('smartrace_session_cars')
    .upsert(rows, { onConflict: 'session_id,controller_id' })
    .select('*');
  if (carsErr) throw carsErr;

  const links = await loadLinks(sb, userId, [...new Set(rows.map((r) => r.external_car_id))]);
  const ctx = { ...session, circuit_id: circuitId };
  for (const car of savedCars || []) {
    if (car.status !== 'pending') continue;
    const vehicleId = links.get(car.external_car_id);
    if (vehicleId) await importCar(sb, userId, ctx, car, vehicleId);
  }
  const final = await refreshSessionStatus(sb, session.id);
  return { status: final ? final.status : 'pending', cars: savedCars || [] };
}

async function applyActions(sb, userId, ev, actions, state) {
  for (const action of actions) {
    switch (action.type) {
      case 'close':
        await flushEventMarks(sb, state.marks);
        await saveSession(sb, state.open);
        await closeSession(sb, state.open, action.reason);
        state.open = null;
        break;
      case 'open': {
        const at = new Date(ev.event_time_ms).toISOString();
        const { data, error } = await sb
          .from('smartrace_sessions')
          .insert([{
            user_id: userId,
            type: String(action.sessionType || 'training').toLowerCase(),
            status: 'open',
            track_name: state.lastTrack,
            started_at: at,
            last_event_at: at,
            last_received_at: new Date().toISOString(),
          }])
          .select('*')
          .single();
        if (error) throw error;
        state.open = sessionFromRow(data);
        break;
      }
      case 'attach':
        if (state.open) {
          state.attachedTo = state.open.id;
          state.open.last_event_at_ms = Math.max(state.open.last_event_at_ms, ev.event_time_ms);
          state.open.last_received_at_ms = Date.now();
          if (ev.event_type === 'ui.lap_update') state.open.lap_count += 1;
          state.open.dirty = true;
        }
        break;
      case 'set_track':
        if (action.name && action.name !== state.lastTrack) {
          state.lastTrack = action.name;
          await sb
            .from('integration_tokens')
            .update({ last_track_name: action.name })
            .eq('user_id', userId)
            .eq('source', SOURCE)
            .is('revoked_at', null);
        }
        if (state.open && action.name) {
          state.open.track_name = action.name;
          state.open.dirty = true;
          state.attachedTo = state.open.id;
        }
        break;
      case 'mark_closing':
        if (state.open) {
          state.open.status = 'closing';
          state.open.dirty = true;
        }
        break;
      case 'set_result':
        if (state.open) {
          if (action.sessionType) state.open.type = String(action.sessionType).toLowerCase();
          state.open.result = action.result;
          state.open.dirty = true;
        }
        break;
      case 'remove_controller':
        if (state.open && !state.open.removed_controllers.includes(action.controllerId)) {
          state.open.removed_controllers = [...state.open.removed_controllers, action.controllerId];
          state.open.dirty = true;
        }
        break;
      default:
        break;
    }
  }
}

/**
 * Procesa los eventos pendientes del usuario en orden y, si procede, cierra la sesión
 * abierta por inactividad.
 * @param {import('@supabase/supabase-js').SupabaseClient} sb
 * @param {string} userId
 * @param {{ nowMs?: number }} [opts]
 */
function processUserEvents(sb, userId, opts = {}) {
  return runForUser(userId, async () => {
    const state = {
      open: await loadOpenSession(sb, userId),
      lastTrack: await loadLastTrack(sb, userId),
      marks: [],
      attachedTo: null,
    };
    let processed = 0;

    for (;;) {
      const { data: batch, error } = await sb
        .from('smartrace_events')
        .select('id, event_type, event_time_ms, controller_id, lap, payload')
        .eq('user_id', userId)
        .is('processed_at', null)
        .order('event_time_ms', { ascending: true })
        .order('id', { ascending: true })
        .limit(EVENTS_BATCH);
      if (error) throw error;
      if (!batch || !batch.length) break;

      for (const row of batch) {
        const ev = {
          id: row.id,
          event_type: row.event_type,
          event_time_ms: Number(row.event_time_ms),
          event_data: (row.payload && row.payload.event_data) || {},
        };
        state.attachedTo = null;
        const actions = planEvent(state.open, ev);
        await applyActions(sb, userId, ev, actions, state);
        state.marks.push({ id: row.id, sessionId: state.attachedTo });
        processed += 1;
      }
      await flushEventMarks(sb, state.marks);
      await saveSession(sb, state.open);
      if (batch.length < EVENTS_BATCH) break;
    }

    const nowMs = opts.nowMs ?? Date.now();
    if (state.open && shouldCloseStale(state.open, nowMs)) {
      await closeSession(sb, state.open, state.open.status === 'closing' ? 'status_ended' : 'timeout');
      state.open = null;
    }
    return { processed, openSessionId: state.open ? state.open.id : null };
  });
}

/**
 * Cierra sesiones inactivas de todos los usuarios (llamado periódicamente).
 * @param {import('@supabase/supabase-js').SupabaseClient} sb
 */
async function closeStaleSessionsForAllUsers(sb, nowMs = Date.now()) {
  // last_received_at es hora del servidor (no la del dispositivo).
  const cutoff = new Date(nowMs - SESSION_CLOSING_GRACE_MS).toISOString();
  const { data, error } = await sb
    .from('smartrace_sessions')
    .select('user_id')
    .in('status', ['open', 'closing'])
    .lt('last_received_at', cutoff)
    .limit(200);
  if (error) throw error;
  const users = [...new Set((data || []).map((r) => r.user_id))];
  for (const userId of users) {
    try {
      await processUserEvents(sb, userId, { nowMs });
    } catch (e) {
      console.warn('[smartrace] cierre por inactividad falló', userId, e.message);
    }
  }
  return { users: users.length };
}

async function getOwnedCar(sb, userId, carId) {
  const { data, error } = await sb
    .from('smartrace_session_cars')
    .select('*')
    .eq('id', carId)
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

async function getSession(sb, sessionId) {
  const { data } = await sb.from('smartrace_sessions').select('*').eq('id', sessionId).maybeSingle();
  return data ? sessionFromRow(data) : null;
}

/**
 * Vincula un coche de SmartRace a un vehículo del garaje (para siempre) e importa ese coche
 * y cualquier otro pendiente con la misma identidad.
 */
function linkCarToVehicle(sb, userId, carId, vehicleId) {
  return runForUser(userId, async () => {
    const car = await getOwnedCar(sb, userId, carId);
    if (!car) return { error: { status: 404, message: 'Coche no encontrado' } };

    const { data: vehicle } = await sb
      .from('vehicles')
      .select('id')
      .eq('id', vehicleId)
      .eq('user_id', userId)
      .maybeSingle();
    if (!vehicle) return { error: { status: 404, message: 'Vehículo no encontrado' } };

    const { error: linkErr } = await sb.from('external_vehicle_links').upsert(
      [{
        user_id: userId,
        source: SOURCE,
        external_car_id: car.external_car_id,
        external_name: car.external_name,
        vehicle_id: vehicleId,
        updated_at: new Date().toISOString(),
      }],
      { onConflict: 'user_id,source,external_car_id' },
    );
    if (linkErr) throw linkErr;

    const { data: sameCars, error: sameErr } = await sb
      .from('smartrace_session_cars')
      .select('*')
      .eq('user_id', userId)
      .eq('external_car_id', car.external_car_id)
      .in('status', ['pending', 'error']);
    if (sameErr) throw sameErr;

    const targets = (sameCars || []).filter((c) => c.id === car.id || c.status === 'pending');
    const sessionsTouched = new Set();
    let imported = 0;
    let lastError = null;
    for (const c of targets) {
      const session = await getSession(sb, c.session_id);
      if (!session || ['open', 'closing', 'discarded'].includes(session.status)) continue;
      const r = await importCar(sb, userId, session, c, vehicleId);
      if (r.ok) imported += 1;
      else if (c.id === car.id) lastError = r.error;
      sessionsTouched.add(c.session_id);
    }
    for (const sid of sessionsTouched) await refreshSessionStatus(sb, sid);
    if (lastError) return { error: { status: 400, message: lastError } };
    return { error: null, imported };
  });
}

function ignoreCar(sb, userId, carId) {
  return runForUser(userId, async () => {
    const car = await getOwnedCar(sb, userId, carId);
    if (!car) return { error: { status: 404, message: 'Coche no encontrado' } };
    if (car.status === 'imported') return { error: { status: 400, message: 'Este coche ya está guardado' } };
    await sb
      .from('smartrace_session_cars')
      .update({ status: 'ignored', updated_at: new Date().toISOString() })
      .eq('id', carId);
    await refreshSessionStatus(sb, car.session_id);
    return { error: null };
  });
}

function discardSession(sb, userId, sessionId) {
  return runForUser(userId, async () => {
    const { data: session } = await sb
      .from('smartrace_sessions')
      .select('id, status')
      .eq('id', sessionId)
      .eq('user_id', userId)
      .maybeSingle();
    if (!session) return { error: { status: 404, message: 'Sesión no encontrada' } };
    if (['open', 'closing'].includes(session.status)) {
      return { error: { status: 400, message: 'La sesión sigue en curso' } };
    }
    await sb
      .from('smartrace_session_cars')
      .update({ status: 'ignored', updated_at: new Date().toISOString() })
      .eq('session_id', sessionId)
      .in('status', ['pending', 'error']);
    await sb
      .from('smartrace_sessions')
      .update({ status: 'discarded', updated_at: new Date().toISOString() })
      .eq('id', sessionId);
    return { error: null };
  });
}

/** Cierra ya la sesión en curso (botón «Terminar sesión» en la web). */
function closeOpenSessionNow(sb, userId) {
  return runForUser(userId, async () => {
    const open = await loadOpenSession(sb, userId);
    if (!open) return { error: { status: 404, message: 'No hay ninguna sesión en curso' } };
    const res = await closeSession(sb, open, 'manual');
    return { error: null, status: res ? res.status : null };
  });
}

module.exports = {
  SOURCE,
  runForUser,
  storeSmartRaceEvent,
  processUserEvents,
  closeSession,
  closeStaleSessionsForAllUsers,
  linkCarToVehicle,
  ignoreCar,
  discardSession,
  closeOpenSessionNow,
  refreshSessionStatus,
};
