'use strict';

/**
 * Parrilla de una competición: ajustes, mangas y carril de cada piloto por ronda.
 * Las mangas se calculan siempre a partir del orden de salida, así no quedan
 * desfasadas al añadir o quitar pilotos.
 *
 * `buildHeats` tiene un gemelo en frontend/src/utils/startGrid.js. Los dos pasan
 * los casos de __tests__/fixtures/start-grid-cases.json.
 */

const { sortParticipantsByStartOrder } = require('./competitionStartOrder');
const { MAX_LANES } = require('./competitionHeatFormat');

const DEFAULT_GRID = Object.freeze({
  order_mode: 'manual',
  by_category: false,
  qualifying_order: 'fastest',
  lane_mode: 'order',
  mix_categories: false,
});

const GRID_CHOICES = {
  order_mode: ['manual', 'qualifying', 'draw'],
  qualifying_order: ['fastest', 'slowest'],
  lane_mode: ['order', 'draw', 'manual'],
};

const MAX_QUALIFYING_MS = 100 * 60 * 1000;

/** Completa los ajustes guardados con los valores por defecto. */
function normalizeGrid(raw) {
  const grid = { ...DEFAULT_GRID };
  if (!raw || typeof raw !== 'object') return grid;
  Object.entries(GRID_CHOICES).forEach(([key, allowed]) => {
    if (allowed.includes(raw[key])) grid[key] = raw[key];
  });
  grid.by_category = raw.by_category === true;
  grid.mix_categories = raw.mix_categories === true;
  return grid;
}

/** Agrupa por categoría conservando el orden de aparición. */
function groupByCategory(participants) {
  const groups = new Map();
  participants.forEach((p) => {
    const key = p.category_id ?? null;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(p);
  });
  return [...groups.values()];
}

/** Reparte en las mangas mínimas, con tamaños parejos: 5 pilotos en 4 carriles → 3 + 2. */
function splitEvenly(list, lanes) {
  const count = Math.ceil(list.length / lanes);
  const out = [];
  let from = 0;
  for (let i = 0; i < count; i += 1) {
    const size = Math.floor(list.length / count) + (i < list.length % count ? 1 : 0);
    out.push(list.slice(from, from + size));
    from += size;
  }
  return out;
}

/** Carril de la ronda 1 dentro de una manga: respeta el elegido y rellena los libres en orden. */
function assignLanes(heat, lanes, laneMode) {
  const used = new Set();
  const chosen = heat.map((p) => {
    const lane = laneMode === 'order' ? null : Number(p.start_lane);
    if (!Number.isInteger(lane) || lane < 1 || lane > lanes || used.has(lane)) return null;
    used.add(lane);
    return lane;
  });
  let next = 1;
  return heat.map((p, i) => {
    if (chosen[i] != null) return { id: p.id, lane: chosen[i] };
    while (used.has(next)) next += 1;
    used.add(next);
    return { id: p.id, lane: next };
  });
}

/**
 * @param {Array<{ id: string, category_id?: string|null, start_lane?: number|null }>} ordered en orden de salida
 * @param {number} lanes
 * @param {object} grid ajustes normalizados
 * @returns {Array<Array<{ id: string, lane: number }>>}
 */
function buildHeats(ordered, lanes, grid) {
  if (!ordered.length || !Number.isInteger(lanes) || lanes < 1) return [];
  const groups = grid.by_category ? groupByCategory(ordered) : [ordered];
  const blocks = grid.by_category && grid.mix_categories ? [groups.flat()] : groups;
  return blocks
    .flatMap((block) => splitEvenly(block, lanes))
    .map((heat) => assignLanes(heat, lanes, grid.lane_mode));
}

/** Carril de un piloto en una ronda. Con rotación avanza uno por ronda. */
function laneForRound(startLane, round, lanes, rotation) {
  return rotation ? ((startLane - 1 + round - 1) % lanes) + 1 : startLane;
}

/** Carriles de la competición: los propios o, si no, los del circuito. */
function competitionLanes(competition) {
  const circuit = Array.isArray(competition?.circuits) ? competition.circuits[0] : competition?.circuits;
  const lanes = Number(competition?.num_lanes) || Number(circuit?.num_lanes) || 0;
  return lanes >= 1 ? Math.min(Math.floor(lanes), MAX_LANES) : null;
}

/**
 * Participantes en orden de salida con `start_heat` (manga) y `round_lanes`
 * (carril en cada ronda), o ambos null si no es una carrera simultánea.
 */
function withStartGrid(competition, participants) {
  const ordered = sortParticipantsByStartOrder(participants);
  const lanes = competition?.heat_mode === 'SIMULTANEOUS' ? competitionLanes(competition) : null;
  const slots = new Map();
  if (lanes) {
    buildHeats(ordered, lanes, normalizeGrid(competition.start_grid)).forEach((heat, i) => {
      heat.forEach(({ id, lane }) => slots.set(id, { heat: i + 1, lane }));
    });
  }
  const rounds = Math.max(Number(competition?.rounds) || 1, 1);
  return ordered.map((p) => {
    const slot = slots.get(p.id);
    return {
      ...p,
      start_heat: slot ? slot.heat : null,
      round_lanes: slot
        ? Array.from({ length: rounds }, (_, i) =>
            laneForRound(slot.lane, i + 1, lanes, Boolean(competition.lane_rotation)))
        : null,
    };
  });
}

/** Lee lo necesario de la competición y añade la parrilla. `*` funciona aunque falte la migración. */
async function loadWithStartGrid(supabase, competitionId, participants) {
  const { data, error } = await supabase
    .from('competitions')
    .select('*, circuits(num_lanes)')
    .eq('id', competitionId)
    .maybeSingle();
  if (error) throw error;
  return withStartGrid(data, participants);
}

/**
 * Valida el cuerpo de PUT /start-grid: ajustes y todos los pilotos en orden de salida.
 * @param {object} body
 * @param {string[]} existingIds participantes de la competición
 * @returns {{ error: string } | { grid: object, rows: Array<{ id: string, values: object }> }}
 */
function parseStartGrid(body, existingIds) {
  const settings = body?.settings;
  if (!settings || typeof settings !== 'object') return { error: 'Faltan los ajustes de la parrilla' };
  for (const [key, allowed] of Object.entries(GRID_CHOICES)) {
    if (settings[key] !== undefined && !allowed.includes(settings[key])) {
      return { error: `Valor no válido en ${key}` };
    }
  }
  const list = Array.isArray(body.participants) ? body.participants : [];
  const ids = new Set(list.map((p) => String(p?.id)));
  if (ids.size !== list.length) return { error: 'Hay pilotos repetidos en la parrilla' };
  if (list.length !== existingIds.length || existingIds.some((id) => !ids.has(String(id)))) {
    return { error: 'Los participantes han cambiado. Recarga la página y vuelve a intentarlo.' };
  }

  const rows = [];
  for (const [i, p] of list.entries()) {
    const time = p.qualifying_time_ms ?? null;
    const lane = p.start_lane ?? null;
    if (time !== null && (!Number.isInteger(time) || time < 1 || time >= MAX_QUALIFYING_MS)) {
      return { error: 'Tiempo de clasificatoria no válido' };
    }
    if (lane !== null && (!Number.isInteger(lane) || lane < 1 || lane > MAX_LANES)) {
      return { error: 'Carril no válido' };
    }
    rows.push({
      id: p.id,
      values: { start_order: i + 1, qualifying_time_ms: time, start_lane: lane },
    });
  }
  return { grid: normalizeGrid(settings), rows };
}

module.exports = {
  DEFAULT_GRID,
  normalizeGrid,
  buildHeats,
  laneForRound,
  withStartGrid,
  loadWithStartGrid,
  parseStartGrid,
};
