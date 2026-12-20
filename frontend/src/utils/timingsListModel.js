/**
 * Lógica pura del listado de tiempos (/timings): agrupación por circuito, ranking,
 * récords personales e indicadores. Sin React para poder testearla aislada.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** "mm:ss.mmm" (o "ss.mmm") → segundos. Devuelve null si no se puede leer. */
export function parseTimeSeconds(timeStr) {
  if (timeStr == null || timeStr === '') return null;
  const raw = String(timeStr).trim();
  const parts = raw.split(':');
  let minutes = 0;
  let rest = raw;
  if (parts.length === 2) {
    minutes = Number(parts[0]);
    rest = parts[1];
  }
  const secs = Number(rest);
  if (!Number.isFinite(minutes) || !Number.isFinite(secs)) return null;
  return minutes * 60 + secs;
}

/** Vuelta o total en formato compacto: "5.812", "58.310", "1:58.402". */
export function formatLapTime(timeStr) {
  const s = parseTimeSeconds(timeStr);
  if (s == null) return '—';
  if (s < 60) return s.toFixed(3);
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return `${m}:${r.toFixed(3).padStart(6, '0')}`;
}

/** Diferencia en segundos con 3 decimales: "+0.143". */
export function formatGap(seconds) {
  if (seconds == null || !Number.isFinite(seconds)) return '—';
  return `+${seconds.toFixed(3)}`;
}

export function circuitNameOf(timing, fallback = '') {
  return timing.circuit || timing.circuits?.name || fallback;
}

function circuitKeyOf(timing, fallback) {
  return timing.circuit_id || timing.circuits?.id || `name:${circuitNameOf(timing, fallback)}`;
}

/** Clave de combinación: coche + circuito + carril + nº de vueltas. */
export function comboKeyOf(timing, fallbackCircuit = '') {
  return [
    timing.vehicle_id,
    circuitKeyOf(timing, fallbackCircuit),
    timing.lane || '-',
    timing.laps || '-',
  ].join('|');
}

const byDateDesc = (a, b) => new Date(b.timing_date) - new Date(a.timing_date);
const lapSecs = (t) => parseTimeSeconds(t.best_lap_time) ?? Infinity;
const totalSecs = (t) => parseTimeSeconds(t.total_time) ?? Infinity;

/**
 * Sesiones que mejoraron la mejor vuelta previa de su combinación (la primera sesión
 * de una combinación no cuenta como récord).
 * @returns {Set<string|number>} ids de sesión
 */
export function findPersonalBestIds(timings) {
  const ids = new Set();
  const best = new Map();
  [...timings]
    .sort((a, b) => new Date(a.timing_date) - new Date(b.timing_date))
    .forEach((t) => {
      const k = comboKeyOf(t);
      const s = lapSecs(t);
      if (!Number.isFinite(s)) return;
      if (best.has(k) && s < best.get(k)) ids.add(t.id);
      if (!best.has(k) || s < best.get(k)) best.set(k, s);
    });
  return ids;
}

/** Filtra sesiones por periodo ('all' | número de días hacia atrás desde now). */
export function filterByPeriod(timings, period, now = new Date()) {
  const days = Number(period);
  if (!period || period === 'all' || !Number.isFinite(days)) return timings;
  const from = now.getTime() - days * DAY_MS;
  return timings.filter((t) => new Date(t.timing_date).getTime() >= from);
}

/**
 * Secciones por circuito con sus combinaciones ordenadas por mejor vuelta.
 * La posición se calcula dentro del circuito (todas las combinaciones del circuito).
 */
export function buildCircuitSections(timings, { noCircuit = '—' } = {}) {
  const sections = new Map();
  timings.forEach((t) => {
    const ck = circuitKeyOf(t, noCircuit);
    if (!sections.has(ck)) {
      sections.set(ck, {
        key: ck,
        circuit_id: t.circuit_id || t.circuits?.id || null,
        name: circuitNameOf(t, noCircuit),
        num_lanes: t.circuits?.num_lanes ?? null,
        combos: new Map(),
      });
    }
    const section = sections.get(ck);
    const k = comboKeyOf(t, noCircuit);
    if (!section.combos.has(k)) {
      section.combos.set(k, {
        key: k,
        vehicle_id: t.vehicle_id,
        vehicle_label: [t.vehicle_manufacturer, t.vehicle_model].filter(Boolean).join(' ').trim(),
        circuit_id: section.circuit_id,
        circuit_name: section.name,
        lane: t.lane ? String(t.lane) : '',
        laps: t.laps ?? null,
        sessions: [],
      });
    }
    section.combos.get(k).sessions.push(t);
  });

  return [...sections.values()]
    .map((section) => {
      const combos = [...section.combos.values()].map((c) => {
        const sessions = [...c.sessions].sort(byDateDesc);
        const best = [...sessions].sort((a, b) => lapSecs(a) - lapSecs(b))[0];
        const withTotal = sessions.filter((s) => Number.isFinite(totalSecs(s)));
        const bestTotal = withTotal.length ? [...withTotal].sort((a, b) => totalSecs(a) - totalSecs(b))[0] : null;
        const last = sessions[0];
        const prev = sessions[1];
        const trend =
          prev && Number.isFinite(lapSecs(last)) && Number.isFinite(lapSecs(prev))
            ? lapSecs(last) - lapSecs(prev)
            : null;
        return { ...c, sessions, best, bestTotal, last, trend, bestSeconds: lapSecs(best) };
      });
      combos.sort((a, b) => a.bestSeconds - b.bestSeconds);
      const lead = combos[0]?.bestSeconds;
      combos.forEach((c, i) => {
        c.position = i + 1;
        c.gapToLeader = i === 0 || !Number.isFinite(c.bestSeconds) ? null : c.bestSeconds - lead;
      });
      const lanes = [...new Set(combos.map((c) => c.lane).filter(Boolean))].sort(
        (a, b) => Number(a) - Number(b) || a.localeCompare(b),
      );
      const lastDate = combos.reduce(
        (acc, c) => (new Date(c.last.timing_date) > acc ? new Date(c.last.timing_date) : acc),
        new Date(0),
      );
      return { ...section, combos, lanes, record: combos[0]?.best ?? null, lastDate };
    })
    .sort((a, b) => b.lastDate - a.lastDate);
}

/** Agrupa sesiones por día (YYYY-MM-DD), del más reciente al más antiguo. */
export function groupSessionsByDay(sessions) {
  const map = new Map();
  [...sessions].sort(byDateDesc).forEach((s) => {
    const day = String(s.timing_date || '').slice(0, 10);
    if (!map.has(day)) map.set(day, []);
    map.get(day).push(s);
  });
  return [...map.entries()].map(([day, list]) => ({ day, sessions: list }));
}

/** Días naturales entre dos fechas (ignorando la hora). */
export function daysBetween(from, to) {
  const a = new Date(from);
  const b = new Date(to);
  const ua = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const ub = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((ub - ua) / DAY_MS);
}

/** Indicadores de la cabecera (ventana de 30 días). */
export function computeTimingsKpis(timings, now = new Date()) {
  const t0 = now.getTime();
  const in30 = timings.filter((t) => t0 - new Date(t.timing_date).getTime() <= 30 * DAY_MS);
  const prev30 = timings.filter((t) => {
    const d = t0 - new Date(t.timing_date).getTime();
    return d > 30 * DAY_MS && d <= 60 * DAY_MS;
  });
  const pbIds = findPersonalBestIds(timings);
  const records = in30.filter((t) => pbIds.has(t.id)).sort(byDateDesc);
  const vehiclesIn30 = new Set(in30.map((t) => t.vehicle_id));
  const vehiclesAll = new Set(timings.map((t) => t.vehicle_id));
  const sorted = [...timings].sort(byDateDesc);
  const lastSession = sorted[0] || null;
  const lastDay = lastSession ? String(lastSession.timing_date).slice(0, 10) : null;
  const lastDaySessions = lastDay ? timings.filter((t) => String(t.timing_date).slice(0, 10) === lastDay).length : 0;
  return {
    sessions30: in30.length,
    sessionsDelta: in30.length - prev30.length,
    records30: records.length,
    lastRecord: records[0] || null,
    vehicles30: vehiclesIn30.size,
    vehiclesTotal: vehiclesAll.size,
    lastSession,
    lastSessionDaysAgo: lastSession ? daysBetween(lastSession.timing_date, now) : null,
    lastDaySessions,
  };
}

/** setup_snapshot puede ser string JSON (legado) o objeto/array (jsonb desde PostgREST). */
export function hasMeaningfulSetupSnapshot(raw) {
  if (raw == null || raw === '') return false;
  if (typeof raw === 'string') {
    const s = raw.trim();
    return !(!s || s === 'null' || s === '[]' || s === '{}');
  }
  if (Array.isArray(raw)) return raw.length > 0;
  if (typeof raw === 'object') return Object.keys(raw).length > 0;
  return false;
}

/** Detalle de sesión (resumen, vueltas y/o reglaje): no solo si hay snapshot. */
export function hasSessionDetail(timing) {
  if (!timing) return false;
  if (hasMeaningfulSetupSnapshot(timing.setup_snapshot)) return true;
  if (timing.has_laps) return true;
  const n = Number(timing.laps);
  return Number.isFinite(n) && n > 0;
}

/** Análisis de rendimiento: solo si hay vueltas en timing_laps (flag has_laps de /api/timings). */
export function hasLapData(timing) {
  return Boolean(timing?.has_laps);
}
