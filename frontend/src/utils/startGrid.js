/**
 * Parrilla de una competición: orden de salida, mangas y carriles (funciones puras).
 * `buildHeats` es gemelo del de backend/lib/competitionStartGrid.js: los dos pasan los
 * casos de backend/__tests__/fixtures/start-grid-cases.json.
 */

const DEFAULT_GRID = {
  order_mode: 'manual',
  by_category: false,
  qualifying_order: 'fastest',
  lane_mode: 'order',
  mix_categories: false,
};

export function normalizeGrid(raw) {
  return { ...DEFAULT_GRID, ...(raw || {}) };
}

/** Agrupa por categoría conservando el orden de aparición. */
export function groupByCategory(participants) {
  const groups = new Map();
  participants.forEach((p) => {
    const key = p.category_id ?? null;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(p);
  });
  return [...groups].map(([categoryId, list]) => ({ categoryId, list }));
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

/** Mangas en orden, cada una con sus pilotos y el carril de la ronda 1. */
export function buildHeats(ordered, lanes, grid) {
  if (!ordered.length || !Number.isInteger(lanes) || lanes < 1) return [];
  const groups = grid.by_category ? groupByCategory(ordered).map((g) => g.list) : [ordered];
  const blocks = grid.by_category && grid.mix_categories ? [groups.flat()] : groups;
  return blocks
    .flatMap((block) => splitEvenly(block, lanes))
    .map((heat) => assignLanes(heat, lanes, grid.lane_mode));
}

export function competitionLanes(competition) {
  return Number(competition?.num_lanes) || Number(competition?.circuits?.num_lanes) || null;
}

/** Aplica `sortBlock` a cada categoría, o a todos si no se ordena por categoría. */
export function sortWithinBlocks(participants, byCategory, sortBlock) {
  const blocks = byCategory ? groupByCategory(participants).map((g) => g.list) : [participants];
  return blocks.flatMap(sortBlock);
}

/** Orden según la clasificatoria. Quien no tiene tiempo cuenta como el más lento. */
export function sortByQualifying(list, direction) {
  const sign = direction === 'slowest' ? -1 : 1;
  const value = (p) => p.qualifying_time_ms ?? Number.MAX_SAFE_INTEGER;
  return [...list].sort((a, b) => sign * (value(a) - value(b)));
}

/** Copia barajada (Fisher-Yates). */
export function shuffle(list, random = Math.random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Carril de un piloto en una ronda (`round_lanes` lo calcula el servidor). */
export function laneInRound(participant, round) {
  return participant?.round_lanes?.[Number(round) - 1] ?? null;
}

/** Orden en pista: por manga y, dentro de ella, por orden de salida. */
export function compareOnTrack(a, b) {
  const last = Number.MAX_SAFE_INTEGER;
  return (a.start_heat ?? last) - (b.start_heat ?? last) || (a.start_order ?? last) - (b.start_order ?? last);
}

/** mm:ss.mmm → milisegundos, o null si está vacío o no es válido. */
export function timeToMs(value) {
  const match = /^(\d{2}):(\d{2})\.(\d{3})$/.exec(value || '');
  if (!match) return null;
  const [, min, sec, ms] = match.map(Number);
  return (min * 60 + sec) * 1000 + ms || null;
}

/** Milisegundos → mm:ss.mmm ('' si no hay tiempo). */
export function msToTime(ms) {
  if (!ms) return '';
  const pad = (n, size = 2) => String(n).padStart(size, '0');
  return `${pad(Math.floor(ms / 60000))}:${pad(Math.floor((ms % 60000) / 1000))}.${pad(ms % 1000, 3)}`;
}
