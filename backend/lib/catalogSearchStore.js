'use strict';

/**
 * Índice del buscador en memoria. La primera búsqueda lee el catálogo entero (solo las
 * columnas que se buscan); después se pide a la base de datos únicamente lo que ha cambiado.
 */

const { buildSearchIndex } = require('./catalogSearch');

const PAGE_SIZE = 1000;
const CHECK_MS = 60 * 1000;
/** Recarga completa: recoge cambios hechos por SQL que no tocan `updated_at`. */
const FULL_RELOAD_MS = 6 * 60 * 60 * 1000;
/** Margen por si los relojes del servidor y de la base de datos no coinciden. */
const OVERLAP_MS = 60 * 1000;

const ITEM_SELECT =
  'id, reference, ean, manufacturer_id, model_name, vehicle_type, traction, motor_position, commercial_release_year, discontinued, upcoming_release, dorsal, car_make, car_model, created_at';
const ALIAS_SELECT = 'id, catalog_item_id, alias_reference, ean';

let state = null;
let pending = null;
let stale = false;

async function fetchAll(buildQuery) {
  const rows = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await buildQuery()
      .order('id', { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message || 'Error al leer el catálogo');
    rows.push(...(data || []));
    if ((data || []).length < PAGE_SIZE) return rows;
  }
}

const readItems = (sb) => sb.from('slot_catalog_items').select(ITEM_SELECT);
const readAliases = (sb) => sb.from('slot_catalog_item_aliases').select(ALIAS_SELECT);
const fetchBrands = (sb) => fetchAll(() => sb.from('slot_catalog_brands').select('id, name'));

const byId = (rows) => new Map(rows.map((row) => [row.id, row]));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function toState({ items, aliases, brands, checkedAt, loadedAt }) {
  const index = buildSearchIndex({ items: [...items.values()], aliases: [...aliases.values()], brands });
  return { items, aliases, brands, checkedAt, loadedAt, index };
}

async function loadAll(sb, now) {
  const [items, aliases, brands] = await Promise.all([
    fetchAll(() => readItems(sb)),
    fetchAll(() => readAliases(sb)),
    fetchBrands(sb),
  ]);
  return toState({ items: byId(items), aliases: byId(aliases), brands, checkedAt: now, loadedAt: now });
}

/** Aplica a `current` las filas nuevas o cambiadas. Devuelve el mismo Map si no hay cambios. */
async function syncTable(sb, { table, read, column, since, current }) {
  const [changed, total] = await Promise.all([
    fetchAll(() => read(sb).gte(column, since)),
    sb.from(table).select('id', { count: 'exact', head: true }),
  ]);
  if (total.error) throw new Error(total.error.message);
  const fresh = changed.filter((row) => !same(row, current.get(row.id)));
  const next = fresh.length ? new Map(current) : current;
  for (const row of fresh) next.set(row.id, row);
  // Si no cuadra el número de filas es que se ha borrado alguna.
  return next.size === total.count ? next : byId(await fetchAll(() => read(sb)));
}

async function refresh(sb, current, now) {
  const since = new Date(current.checkedAt - OVERLAP_MS).toISOString();
  const [items, aliases, brands] = await Promise.all([
    syncTable(sb, {
      table: 'slot_catalog_items', read: readItems, column: 'updated_at', since, current: current.items,
    }),
    syncTable(sb, {
      table: 'slot_catalog_item_aliases', read: readAliases, column: 'created_at', since, current: current.aliases,
    }),
    fetchBrands(sb),
  ]);
  if (items === current.items && aliases === current.aliases && same(brands, current.brands)) {
    return { ...current, checkedAt: now };
  }
  return toState({ items, aliases, brands, checkedAt: now, loadedAt: current.loadedAt });
}

/**
 * @param {object} sb cliente de Supabase con lectura del catálogo
 * @returns {Promise<{ docs: object[], vocabulary: Set<string> }>}
 */
async function getCatalogSearchIndex(sb, now = Date.now()) {
  if (state && !stale && now - state.checkedAt < CHECK_MS) return state.index;
  if (!pending) {
    stale = false;
    const load = state && now - state.loadedAt < FULL_RELOAD_MS
      ? refresh(sb, state, now)
      : loadAll(sb, now);
    pending = load
      .then((next) => { state = next; })
      .catch((err) => {
        // Con un índice anterior se sigue buscando; sin él, el error llega a la ruta.
        if (!state) throw err;
        console.warn('[catalogSearch] refresco fallido', err.message);
        state = { ...state, checkedAt: now };
      })
      .finally(() => { pending = null; });
  }
  await pending;
  return state.index;
}

/** Tras escribir en el catálogo: la siguiente búsqueda comprueba los cambios. */
function markCatalogSearchStale() {
  stale = true;
}

function resetCatalogSearchStore() {
  state = null;
  pending = null;
  stale = false;
}

/** Filas completas de unos ids, en el mismo orden. */
async function fetchRowsInOrder(sb, select, ids) {
  if (!ids.length) return [];
  const { data, error } = await sb
    .from('slot_catalog_items_with_ratings')
    .select(select)
    .in('id', ids);
  if (error) throw new Error(error.message);
  const rows = byId(data || []);
  return ids.map((id) => rows.get(id)).filter(Boolean);
}

module.exports = {
  CHECK_MS,
  fetchRowsInOrder,
  getCatalogSearchIndex,
  markCatalogSearchStale,
  resetCatalogSearchStore,
};
