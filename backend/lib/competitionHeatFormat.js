/**
 * Carriles y formato de mangas de una competición.
 * Campos opcionales: solo se escriben si llegan en el body, para no romper
 * instalaciones donde aún no se ha aplicado la migración.
 */

const HEAT_MODES = ['SIMULTANEOUS', 'RALLY'];
const MAX_LANES = 16;

/**
 * @param {object} body
 * @param {{ heat_mode?: string|null }} [existing]
 * @returns {{ fields: object, error?: string }}
 */
function parseHeatFormat(body, existing = {}) {
  const fields = {};
  const has = (k) => Object.prototype.hasOwnProperty.call(body || {}, k);

  if (has('num_lanes')) {
    const raw = body.num_lanes;
    if (raw == null || raw === '') {
      fields.num_lanes = null;
    } else {
      const n = Number(raw);
      if (!Number.isInteger(n) || n < 1 || n > MAX_LANES) {
        return { fields, error: `El número de carriles debe estar entre 1 y ${MAX_LANES}` };
      }
      fields.num_lanes = n;
    }
  }
  if (has('heat_mode')) {
    const raw = body.heat_mode;
    if (raw == null || raw === '') {
      fields.heat_mode = null;
    } else {
      const v = String(raw).trim().toUpperCase();
      if (!HEAT_MODES.includes(v)) return { fields, error: 'Formato de mangas inválido' };
      fields.heat_mode = v;
    }
  }
  if (has('lane_rotation')) {
    fields.lane_rotation = body.lane_rotation == null ? null : Boolean(body.lane_rotation);
  }

  // La rotación solo tiene sentido en modo simultáneo.
  const nextMode = has('heat_mode') ? fields.heat_mode : existing.heat_mode ?? null;
  if (nextMode !== 'SIMULTANEOUS' && (has('heat_mode') || has('lane_rotation'))) {
    fields.lane_rotation = null;
  }
  return { fields };
}

/**
 * Rondas que corre cada piloto según el formato, o null si no se puede deducir.
 * RALLY y SIMULTANEOUS con rotación: una ronda por carril. SIMULTANEOUS sin rotación: 1.
 * @param {{ heat_mode?: string|null, num_lanes?: number|null, lane_rotation?: boolean|null }} f
 * @param {number|null} [fallbackLanes] carriles del circuito
 */
function suggestedRoundsPerDriver(f, fallbackLanes = null) {
  const lanes = Number(f?.num_lanes || fallbackLanes) || null;
  if (f?.heat_mode === 'RALLY') return lanes;
  if (f?.heat_mode === 'SIMULTANEOUS') return f.lane_rotation ? lanes : 1;
  return null;
}

module.exports = { parseHeatFormat, suggestedRoundsPerDriver, HEAT_MODES, MAX_LANES };
