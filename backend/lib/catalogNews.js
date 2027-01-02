'use strict';

/**
 * Novedades: coches que venden las tiendas y no tienen ficha. El cron los apunta en
 * `slot_catalog_news` y un administrador decide si crea la ficha, los une a una o los descarta.
 */

const { catalogCarIdentityColumns } = require('./catalogCarIdentity');
const { mapAliasWriteError } = require('./catalogAliases');
const { buildLookup, findMissingCars } = require('./catalogNewsMatch');
const { readCarNames } = require('./catalogNewsReader');
const { createQuery, httpError, inParallel } = require('./catalogPhotoRun');
const { fetchRowsInOrder, markCatalogSearchStale } = require('./catalogSearchStore');
const { fetchAll } = require('./catalogSnapshot');
const { openaiConfigured } = require('./openaiResponses');
const { chunkArray, POSTGREST_IN_FILTER_CHUNK } = require('./postgrestInFilter');
const { fetchSupabaseRangePage } = require('./supabaseRangePage');

const TABLE = 'slot_catalog_news';
const UPSERT_CHUNK = 200;
const READ_CHUNK = 20;
/** Tope de nombres que se leen con IA al día. El resto espera al siguiente. */
const MAX_READS_PER_DAY = 2000;
const MAX_EXAMPLES = 25;
const LIST_SELECT = `id, reference, ean, shop_name, shops, in_stock, similar_item_id, manufacturer_id, model_name,
  vehicle_type, dorsal, read_at, first_seen_at, slot_catalog_brands(name)`.replace(/\s+/g, ' ');

const db = createQuery('20270102180000_catalog_news_and_quality.sql');
const { count, query } = db;

/** Las tiendas leídas hoy mandan. Una que ha fallado conserva lo último que se supo de ella. */
function mergeShops(before = [], today) {
  const seen = new Set(today.map((entry) => entry.shop));
  return [...today, ...before.filter((entry) => !seen.has(entry.shop))];
}

/** Da por resueltas las pendientes que ya tienen ficha, la haya creado quien la haya creado. */
async function resolveExisting(sb, rows, catalog, now) {
  const lookup = buildLookup(catalog);
  const resolved = new Set();
  for (const row of rows) {
    const itemId = row.status === 'pending' && lookup({ code: row.reference_code, ean: row.ean });
    if (!itemId) continue;
    await query(
      sb.from(TABLE).update({ status: 'created', catalog_item_id: itemId, resolved_at: now })
        .eq('id', row.id).eq('status', 'pending'),
    );
    resolved.add(row.id);
  }
  return resolved.size;
}

async function saveMissing(sb, known, missing, now) {
  const byCode = new Map(known.map((row) => [row.reference_code, row]));
  const rows = missing.map(({ manufacturer_id, ...row }) => {
    const before = byCode.get(row.reference_code);
    const shops = mergeShops(before?.shops, row.shops);
    return {
      ...row,
      // Con una tienda menos, la referencia podría salir escrita de otra forma.
      reference: before?.reference || row.reference,
      ean: row.ean || before?.ean || null,
      shops,
      in_stock: shops.some((entry) => entry.in_stock),
      last_seen_at: now,
      // Lo que ya se leyó del nombre no se pisa con la marca deducida de la referencia.
      manufacturer_id: before?.manufacturer_id || manufacturer_id,
    };
  });
  for (const chunk of chunkArray(rows, UPSERT_CHUNK)) {
    await query(sb.from(TABLE).upsert(chunk, { onConflict: 'reference_code' }));
  }
  return missing.filter((row) => !byCode.has(row.reference_code)).length;
}

/** Nombres repartidos por todo el catálogo, para que el modelo copie su estilo. */
function styleExamples(items) {
  const step = Math.max(1, Math.floor(items.length / MAX_EXAMPLES));
  return items
    .filter((_, i) => i % step === 0)
    .slice(0, MAX_EXAMPLES)
    .map((item) => `${item.manufacturer} | ${item.reference} | ${item.model_name}`);
}

async function readPending(sb, catalog, options = {}) {
  if (!openaiConfigured(options.env)) return { skipped: 'no_key' };
  const { data: rows } = await query(
    sb.from(TABLE)
      .select('id, reference, shop_name, shops, manufacturer_id')
      .eq('status', 'pending')
      .is('read_at', null)
      .order('first_seen_at', { ascending: false })
      .order('id', { ascending: true })
      .limit(MAX_READS_PER_DAY),
  );
  const brandNames = new Map(catalog.brands.map((brand) => [brand.id, brand.name]));
  const brandIds = new Map(catalog.brands.map((brand) => [brand.name, brand.id]));
  const context = { brandNames: [...brandIds.keys()], examples: styleExamples(catalog.items) };
  const result = { read: 0, errors: 0, error: null };
  await inParallel(chunkArray(rows, READ_CHUNK), async (chunk) => {
    try {
      const cars = await readCarNames(
        chunk.map((row) => ({ ...row, brand: brandNames.get(row.manufacturer_id) })), context, options,
      );
      const now = new Date().toISOString();
      await inParallel(chunk.map((row, i) => ({ row, car: cars[i] })).filter(({ car }) => car), async ({ row, car }) => {
        const { brand, ...fields } = car;
        await query(
          sb.from(TABLE)
            // La marca que se deduce de la referencia es más fiable que la del nombre.
            .update({ ...fields, manufacturer_id: row.manufacturer_id || brandIds.get(brand) || null, read_at: now })
            .eq('id', row.id),
        );
        result.read += 1;
      });
      return true;
    } catch (e) {
      result.errors += 1;
      result.error = e.message;
      return !e.fatal && !e.status && result.errors < 5;
    }
  });
  return result;
}

/**
 * @param {object} sb cliente con service role
 * @param {{ shop: string, brandCode?: string, hit: object }[]} products lo que el lote de ofertas no ha casado
 * @param {Awaited<ReturnType<typeof import('./catalogSnapshot').loadCatalogSnapshot>>} catalog
 */
async function refreshCatalogNews(sb, products, catalog, options = {}) {
  const now = new Date().toISOString();
  const known = await fetchAll(query, () => sb.from(TABLE)
    .select('id, reference_code, reference, ean, shops, status, manufacturer_id'));
  const resolved = await resolveExisting(sb, known, catalog, now);
  const missing = await findMissingCars(products, catalog, new Set(known.map((row) => row.reference_code)));
  const added = await saveMissing(sb, known, missing, now);
  return { seen: missing.length, added, resolved, names: await readPending(sb, catalog, options) };
}

const pendingCount = (sb) => count(
  sb.from(TABLE).select('id', { count: 'exact', head: true }).eq('status', 'pending').eq('is_car', true),
);

/** `type`: 'cars', o 'other' para lo que no parece un coche completo. */
async function listCatalogNews(sb, { type = 'cars', brandId = null, q = '', page = 1, limit = 24 } = {}) {
  const text = String(q).replace(/[,()"\\%_*]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  const buildQuery = ({ head = false } = {}) => {
    let rows = sb.from(TABLE).select(LIST_SELECT, { count: 'exact', head })
      .eq('status', 'pending')
      .eq('is_car', type !== 'other');
    if (brandId === 'none') rows = rows.is('manufacturer_id', null);
    else if (brandId) rows = rows.eq('manufacturer_id', brandId);
    if (text) {
      const like = `"%${text}%"`;
      rows = rows.or(`reference.ilike.${like},shop_name.ilike.${like},model_name.ilike.${like}`);
    }
    return rows.order('first_seen_at', { ascending: false }).order('reference_code', { ascending: true });
  };
  const { data, count: total } = await fetchSupabaseRangePage(buildQuery, { page, limit })
    .catch((e) => { throw db.toHttpError(e); });
  const similarIds = [...new Set(data.map((row) => row.similar_item_id).filter(Boolean))];
  const similar = similarIds.length
    ? await fetchRowsInOrder(sb, 'id, reference, manufacturer, model_name, image_url', similarIds)
    : [];
  const byId = new Map(similar.map((item) => [item.id, item]));
  return {
    items: data.map(({ slot_catalog_brands: brand, ...row }) => ({
      ...row, manufacturer: brand?.name ?? null, similar: byId.get(row.similar_item_id) ?? null,
    })),
    total,
  };
}

async function fetchPending(sb, ids) {
  const rows = [];
  for (const chunk of chunkArray(ids, POSTGREST_IN_FILTER_CHUNK)) {
    const { data } = await query(sb.from(TABLE).select('*').in('id', chunk).eq('status', 'pending'));
    rows.push(...data);
  }
  return rows;
}

const resolve = (sb, id, status, itemId = null) => query(
  sb.from(TABLE)
    .update({ status, catalog_item_id: itemId, resolved_at: new Date().toISOString() })
    .eq('id', id),
);

/** Crea las fichas que tienen marca y modelo. Las que no, se quedan pendientes y se cuentan. */
async function createFromNews(sb, ids) {
  const result = { created: 0, incomplete: 0, existing: 0 };
  for (const row of await fetchPending(sb, ids)) {
    if (!row.manufacturer_id || !row.model_name) {
      result.incomplete += 1;
      continue;
    }
    const { data, error } = await sb.from('slot_catalog_items').insert({
      reference: row.reference,
      ean: row.ean,
      manufacturer_id: row.manufacturer_id,
      model_name: row.model_name,
      vehicle_type: row.vehicle_type,
      dorsal: row.dorsal,
      ...catalogCarIdentityColumns(row.model_name),
      updated_at: new Date().toISOString(),
    }).select('id').single();
    if (error?.code === '23505') {
      // Ya hay ficha con esa marca y referencia: la próxima pasada del cron la enlaza.
      result.existing += 1;
      await resolve(sb, row.id, 'created');
      continue;
    }
    if (error) throw db.toHttpError(error);
    await resolve(sb, row.id, 'created', data.id);
    result.created += 1;
  }
  if (result.created) markCatalogSearchStale();
  return result;
}

async function dismissNews(sb, ids) {
  for (const chunk of chunkArray(ids, POSTGREST_IN_FILTER_CHUNK)) {
    await query(
      sb.from(TABLE).update({ status: 'dismissed', resolved_at: new Date().toISOString() })
        .in('id', chunk).eq('status', 'pending'),
    );
  }
}

/** Deshace un descarte. */
async function restoreNews(sb, ids) {
  for (const chunk of chunkArray(ids, POSTGREST_IN_FILTER_CHUNK)) {
    await query(
      sb.from(TABLE).update({ status: 'pending', resolved_at: null }).in('id', chunk).eq('status', 'dismissed'),
    );
  }
}

async function requirePending(sb, id) {
  const [row] = await fetchPending(sb, [id]);
  if (!row) throw httpError(404, 'Esta novedad ya no está pendiente');
  return row;
}

/** La ficha se ha creado desde el formulario. */
async function markCreated(sb, id, itemId) {
  await requirePending(sb, id);
  await resolve(sb, id, 'created', itemId);
}

/** Es el mismo coche que otra ficha: guarda su referencia como alternativa. */
async function linkToSimilar(sb, id) {
  const row = await requirePending(sb, id);
  if (!row.similar_item_id) throw httpError(409, 'Esta novedad no tiene una ficha parecida');
  const { error } = await sb.from('slot_catalog_item_aliases').insert({
    catalog_item_id: row.similar_item_id,
    alias_reference: row.reference,
    alias_type: 'market',
    ean: row.ean,
    source: row.shops[0]?.shop?.slice(0, 80) ?? null,
    source_url: row.shops[0]?.url?.length <= 500 ? row.shops[0].url : null,
  });
  const mapped = mapAliasWriteError(error);
  if (mapped) throw httpError(mapped.status, mapped.error);
  await resolve(sb, id, 'linked', row.similar_item_id);
}

module.exports = {
  createFromNews,
  dismissNews,
  linkToSimilar,
  listCatalogNews,
  markCreated,
  pendingCount,
  refreshCatalogNews,
  restoreNews,
};
