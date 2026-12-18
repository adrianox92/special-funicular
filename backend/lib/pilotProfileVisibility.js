'use strict';

/**
 * Reglas de visibilidad de la ficha pública de piloto.
 * Todo es visible por defecto para no cambiar perfiles que ya existían.
 */

const PROFILE_SECTIONS = Object.freeze([
  'stats',
  'brands',
  'collection',
  'best_times',
  'voltage',
  'upcoming_competitions',
  'palmares',
  'participated',
  'organized',
  'clubs',
  'compare',
]);

const BIO_MAX = 500;
const LOCATION_MAX = 80;

/**
 * Normaliza el mapa de secciones: solo claves conocidas, valores boolean; ausente = true.
 * @param {unknown} raw
 * @returns {Record<string, boolean>}
 */
function resolveSections(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const out = {};
  for (const key of PROFILE_SECTIONS) {
    out[key] = src[key] === undefined || src[key] === null ? true : Boolean(src[key]);
  }
  return out;
}

/**
 * Mezcla un parche de secciones (solo claves conocidas) sobre el valor guardado.
 * @param {unknown} stored
 * @param {unknown} patch
 */
function mergeSections(stored, patch) {
  const base = resolveSections(stored);
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return base;
  for (const key of PROFILE_SECTIONS) {
    if (patch[key] !== undefined) base[key] = Boolean(patch[key]);
  }
  return base;
}

/**
 * @param {{ vehicles_default_visible?: boolean|null, vehicles_default_show_timings?: boolean|null }} profile
 * @param {{ visible?: boolean|null, show_timings?: boolean|null }|undefined} row
 * @returns {{ visible: boolean, show_timings: boolean, customized: boolean }}
 */
function resolveVehicleVisibility(profile, row) {
  const defVisible = profile?.vehicles_default_visible !== false;
  const defTimings = profile?.vehicles_default_show_timings !== false;
  if (!row) {
    return { visible: defVisible, show_timings: defVisible && defTimings, customized: false };
  }
  const visible = row.visible !== false;
  return {
    visible,
    show_timings: visible && row.show_timings !== false,
    customized: true,
  };
}

/**
 * @param {object} profile
 * @param {Array<{ id: string }>} vehicles
 * @param {Array<{ vehicle_id: string, visible?: boolean, show_timings?: boolean }>} rows
 * @returns {Map<string, { visible: boolean, show_timings: boolean, customized: boolean }>}
 */
function buildVehicleVisibilityMap(profile, vehicles, rows) {
  const byId = new Map((rows || []).map((r) => [r.vehicle_id, r]));
  const out = new Map();
  for (const v of vehicles || []) {
    out.set(v.id, resolveVehicleVisibility(profile, byId.get(v.id)));
  }
  return out;
}

function cleanText(value, max) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const s = String(value).replace(/\r\n/g, '\n').trim();
  return s === '' ? null : s.slice(0, max);
}

/**
 * Valida y normaliza la lista de ajustes por vehículo que llega del cliente.
 * Descarta ids que no pertenecen al usuario.
 * @param {unknown} raw
 * @param {Set<string>} ownedIds
 */
function sanitizeVehicleSettings(raw, ownedIds) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    const id = item && typeof item === 'object' ? String(item.vehicle_id || '') : '';
    if (!id || seen.has(id) || !ownedIds.has(id)) continue;
    seen.add(id);
    const visible = item.visible !== false;
    out.push({
      vehicle_id: id,
      visible,
      show_timings: visible && item.show_timings !== false,
    });
  }
  return out;
}

/**
 * Fecha (YYYY-MM-DD) de hoy en Europa/Madrid, para decidir si una competición ya pasó.
 * @param {Date} [now]
 */
function todayKey(now = new Date()) {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Madrid',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

/**
 * Filtra y ordena las competiciones próximas (publicadas o en curso, no pasadas).
 * Primero las que están en curso, luego por fecha ascendente; sin fecha al final.
 * @param {Array<object>} items con status y event_date (YYYY-MM-DD|null)
 * @param {{ today?: string, hiddenIds?: string[] }} [opts]
 */
function selectUpcomingCompetitions(items, opts = {}) {
  const today = opts.today || todayKey();
  const hidden = new Set(opts.hiddenIds || []);
  const list = (items || []).filter((c) => {
    if (!c?.id || hidden.has(c.id)) return false;
    const s = String(c.status || '').toLowerCase();
    if (s === 'running') return true;
    if (s !== 'published') return false;
    return !c.event_date || c.event_date >= today;
  });
  return list.sort((a, b) => {
    const ra = String(a.status).toLowerCase() === 'running' ? 0 : 1;
    const rb = String(b.status).toLowerCase() === 'running' ? 0 : 1;
    if (ra !== rb) return ra - rb;
    if (a.event_date && b.event_date && a.event_date !== b.event_date) {
      return a.event_date < b.event_date ? -1 : 1;
    }
    if (a.event_date && !b.event_date) return -1;
    if (!a.event_date && b.event_date) return 1;
    return String(a.name || '').localeCompare(String(b.name || ''), 'es');
  });
}

module.exports = {
  PROFILE_SECTIONS,
  BIO_MAX,
  LOCATION_MAX,
  resolveSections,
  mergeSections,
  resolveVehicleVisibility,
  buildVehicleVisibilityMap,
  sanitizeVehicleSettings,
  cleanText,
  todayKey,
  selectUpcomingCompetitions,
};
