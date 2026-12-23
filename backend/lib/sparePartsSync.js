/**
 * Llena spare_part_catalog desde las tiendas activas. No borra nada: una pieza que una
 * tienda deja de vender sigue sirviendo para dar de alta la que alguien tiene en casa.
 */
const { SPARE_PART_SOURCES } = require('./sparePartSources');
const { sparePartFromHit } = require('./sparePartParse');
const { fetchShopPage } = require('./shopAdapters/fetchShopPage');

const TABLE = 'spare_part_catalog';
const UPSERT_CHUNK = 200;
/** Los recambios cambian poco: basta con leerlos una vez por semana. */
const REFRESH_AFTER_MS = 6.5 * 24 * 60 * 60 * 1000;
const FILLABLE_FIELDS = ['brand', 'category', 'teeth', 'rpm', 'size'];

/** 42P01 (Postgres) y PGRST205 (PostgREST): la migración aún no está aplicada. */
function isMissingTable(error) {
  return Boolean(error) && (error.code === '42P01' || error.code === 'PGRST205');
}

/**
 * Una fila por pieza. Manda la primera tienda en la que aparece y las demás solo
 * rellenan lo que a esa le falta.
 */
function mergeSpareParts(products) {
  const byCode = new Map();
  for (const { hit, type } of products) {
    const part = sparePartFromHit(hit, type);
    if (!part) continue;
    const known = byCode.get(part.reference_code);
    if (!known) {
      byCode.set(part.reference_code, part);
      continue;
    }
    for (const field of FILLABLE_FIELDS) known[field] = known[field] ?? part[field];
    const words = new Set(`${known.search_text} ${part.search_text}`.split(' '));
    known.search_text = [...words].join(' ');
  }
  return [...byCode.values()];
}

async function isRefreshDue(admin, now) {
  const { data, error } = await admin
    .from(TABLE)
    .select('last_seen_at')
    .order('last_seen_at', { ascending: false })
    .limit(1);
  if (isMissingTable(error)) return { due: false, reason: 'missing_table' };
  if (error) throw new Error(error.message);
  const last = data?.[0]?.last_seen_at;
  const due = !last || now.getTime() - new Date(last).getTime() >= REFRESH_AFTER_MS;
  return { due, reason: due ? null : 'recent' };
}

async function activeAdapterKeys(admin) {
  const { data, error } = await admin.from('catalog_shops').select('adapter_key').eq('active', true);
  if (error) throw new Error(error.message);
  return new Set((data || []).map((shop) => shop.adapter_key));
}

/**
 * @returns {Promise<{ skipped?: string, shops: number, saved: number, errors: string[] }>}
 */
async function syncSpareParts({
  admin, now = new Date(), force = false, fetchPage = fetchShopPage, sources = SPARE_PART_SOURCES,
}) {
  const { due, reason } = await isRefreshDue(admin, now);
  if (!due && (reason === 'missing_table' || !force)) {
    return { skipped: reason, shops: 0, saved: 0, errors: [] };
  }

  const active = await activeAdapterKeys(admin);
  const entries = Object.entries(sources).filter(([key]) => active.has(key));
  // Cada una es otra web: se leen a la vez. El orden de `sources` decide qué nombre queda.
  const results = await Promise.all(entries.map(async ([key, read]) => {
    try {
      const result = await read(fetchPage);
      return { ...result, errors: result.errors.map((message) => `${key} ${message}`) };
    } catch (err) {
      return { products: [], errors: [`${key}: ${err?.message || err}`] };
    }
  }));

  const errors = results.flatMap((result) => result.errors);
  const seenAt = now.toISOString();
  const rows = mergeSpareParts(results.flatMap((result) => result.products))
    .map((part) => ({ ...part, last_seen_at: seenAt }));

  let saved = 0;
  for (let from = 0; from < rows.length; from += UPSERT_CHUNK) {
    const chunk = rows.slice(from, from + UPSERT_CHUNK);
    const { error } = await admin.from(TABLE).upsert(chunk, { onConflict: 'reference_code' });
    if (error) errors.push(`Guardado: ${error.message}`);
    else saved += chunk.length;
  }
  return { shops: entries.length, saved, errors };
}

module.exports = { syncSpareParts, mergeSpareParts, isMissingTable };
