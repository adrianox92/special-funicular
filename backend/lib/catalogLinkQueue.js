'use strict';

const { normalizeIdentityText } = require('./catalogCarIdentity');
const { CATALOG_TECH_SPEC_COLUMNS, CATALOG_TECH_SPEC_SELECT, fillEmptyTechSpecsFromCatalog } = require('./catalogTechSpecs');
const {
  buildCatalogIndex,
  compact,
  groupVehicles,
  matchVehicle,
  searchCatalogIndex,
} = require('./catalogLinkMatcher');
const { fetchVehicleImagesForVehicleIds } = require('./fetchVehicleImagesForVehicleIds');
const { pickPreferredVehicleImageUrl } = require('./vehicleImagePick');
const { buildBrandProfiles, detectMissingReference } = require('./catalogMissingRefs');

const PAGE_SIZE = 1000;
const CACHE_MS = 5 * 60 * 1000;
/** Cada cuántos grupos se cede el hilo para no bloquear otras peticiones. */
const YIELD_EVERY = 100;
/** Los ids viajan en la URL de PostgREST; en lotes para no pasarse de longitud. */
const ID_CHUNK = 100;
/** Vehículos con foto por grupo: suficientes para elegir sin mandar listas enormes. */
const MAX_PHOTO_VEHICLES = 50;
const CONFIDENCES = ['high', 'review', 'none'];

const CATALOG_SELECT =
  'id, reference, ean, manufacturer_id, manufacturer, model_name, dorsal, car_make, car_model';

let cache = null;
let pending = null;

async function fetchAll(buildQuery) {
  const rows = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await buildQuery()
      .order('id', { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message || 'Error al leer de la base de datos');
    rows.push(...(data || []));
    if ((data || []).length < PAGE_SIZE) return rows;
  }
}

async function buildQueue(admin) {
  const [items, aliases, brands, vehicles] = await Promise.all([
    fetchAll(() => admin.from('slot_catalog_items_with_ratings').select(CATALOG_SELECT)),
    fetchAll(() => admin.from('slot_catalog_item_aliases').select('id, catalog_item_id, alias_reference, ean')),
    fetchAll(() => admin.from('slot_catalog_brands').select('id, name, reference_prefix')),
    fetchAll(() =>
      admin
        .from('vehicles')
        .select('id, user_id, manufacturer, model, reference, dorsal')
        .is('catalog_item_id', null),
    ),
  ]);

  const index = buildCatalogIndex({ items, aliases, brands });
  const profiles = buildBrandProfiles(items, brands);
  const groups = groupVehicles(vehicles);
  for (let i = 0; i < groups.length; i += 1) {
    if (i > 0 && i % YIELD_EVERY === 0) await new Promise((resolve) => { setImmediate(resolve); });
    const group = groups[i];
    Object.assign(group, matchVehicle(index, group));
    group.missing_in_catalog = detectMissingReference(profiles, group);
    // Mismo nombre pero otra referencia creíble: puede ser otro coche, no se enlaza en bloque.
    if (group.missing_in_catalog && group.confidence === 'high') group.confidence = 'review';
    const words = [group.reference, group.manufacturer, group.model, ...group.other_models].join(' ');
    group.haystack = `${normalizeIdentityText(words)} ${compact(group.reference)}`;
  }
  groups.sort(
    (a, b) =>
      CONFIDENCES.indexOf(a.confidence) - CONFIDENCES.indexOf(b.confidence) ||
      b.vehicle_ids.length - a.vehicle_ids.length ||
      (b.candidates[0]?.score || 0) - (a.candidates[0]?.score || 0) ||
      a.key.localeCompare(b.key),
  );
  return { index, groups, createdAt: Date.now() };
}

async function getQueue(admin, { refresh = false } = {}) {
  if (!refresh && cache && Date.now() - cache.createdAt < CACHE_MS) return cache;
  if (!pending) {
    pending = buildQueue(admin)
      .then((result) => {
        cache = result;
        return result;
      })
      .finally(() => {
        pending = null;
      });
  }
  return pending;
}

function publicGroup(group) {
  const { haystack, vehicle_ids: vehicleIds, ...rest } = group;
  return { ...rest, vehicle_ids: vehicleIds, vehicle_count: vehicleIds.length };
}

/** Fotos de cada vehículo seguidas, con la mejor vista de cada uno por delante. */
function groupPhotos(vehicleIds, rowsByVehicle) {
  return vehicleIds
    .flatMap((id) => {
      const rows = rowsByVehicle.get(id) || [];
      const main = pickPreferredVehicleImageUrl(rows);
      return [...rows].sort((a, b) => (b.image_url === main) - (a.image_url === main));
    })
    .map((row) => ({ url: row.image_url, view_type: row.view_type ?? null, vehicle_id: row.vehicle_id }));
}

async function garagePhotos(admin, groups) {
  const ids = groups.flatMap((g) => g.vehicle_ids.slice(0, MAX_PHOTO_VEHICLES));
  const { data, error } = await fetchVehicleImagesForVehicleIds(admin, ids);
  if (error) throw error;
  const rowsByVehicle = new Map();
  for (const row of data || []) {
    if (!row.image_url) continue;
    if (!rowsByVehicle.has(row.vehicle_id)) rowsByVehicle.set(row.vehicle_id, []);
    rowsByVehicle.get(row.vehicle_id).push(row);
  }
  return new Map(groups.map((g) => [g.key, groupPhotos(g.vehicle_ids, rowsByVehicle)]));
}

async function catalogPhotos(admin, candidates) {
  const ids = [...new Set(candidates.map((c) => c.id))];
  const urls = new Map();
  for (let i = 0; i < ids.length; i += ID_CHUNK) {
    const { data, error } = await admin
      .from('slot_catalog_items')
      .select('id, image_url')
      .in('id', ids.slice(i, i + ID_CHUNK));
    if (error) throw error;
    for (const row of data || []) urls.set(row.id, row.image_url ?? null);
  }
  return urls;
}

/** Las fotos son una ayuda: si fallan, el listado sale sin ellas. */
async function photosOrEmpty(promise) {
  try {
    return await promise;
  } catch (err) {
    console.error('catalog-link-queue fotos:', err);
    return new Map();
  }
}

function withPhoto(candidates, urls) {
  return candidates.map((c) => ({ ...c, image_url: urls.get(c.id) ?? null }));
}

/** Solo se piden las fotos de la página que se va a ver. */
async function withPhotos(admin, groups) {
  const [garage, catalog] = await Promise.all([
    photosOrEmpty(garagePhotos(admin, groups)),
    photosOrEmpty(catalogPhotos(admin, groups.flatMap((g) => g.candidates))),
  ]);
  return groups.map((g) => ({
    ...publicGroup(g),
    photos: garage.get(g.key) || [],
    candidates: withPhoto(g.candidates, catalog),
  }));
}

/** Primero las que tiene más gente: son las fichas que más falta hacen. */
function compareMissing(a, b) {
  return (
    b.user_count - a.user_count ||
    b.missing_in_catalog.reasons.length - a.missing_in_catalog.reasons.length ||
    b.vehicle_ids.length - a.vehicle_ids.length ||
    a.key.localeCompare(b.key)
  );
}

async function listQueue(admin, { confidence, missingReference, q, limit, offset, refresh }) {
  const { groups } = await getQueue(admin, { refresh });
  const words = normalizeIdentityText(q).split(' ').filter(Boolean);
  const searched = groups.filter(
    (g) => (!missingReference || g.missing_reference) && words.every((w) => g.haystack.includes(w)),
  );
  const missing = searched.filter((g) => g.missing_in_catalog).sort(compareMissing);
  const counts = { all: searched.length, high: 0, review: 0, none: 0, missing: missing.length };
  for (const g of searched) counts[g.confidence] += 1;
  let selected = searched;
  if (confidence === 'missing') selected = missing;
  else if (CONFIDENCES.includes(confidence)) selected = searched.filter((g) => g.confidence === confidence);
  return {
    counts,
    vehicles_pending: groups.reduce((acc, g) => acc + g.vehicle_ids.length, 0),
    total: selected.length,
    limit,
    offset,
    rows: await withPhotos(admin, selected.slice(offset, offset + limit)),
  };
}

async function searchCatalog(admin, query) {
  const { index } = await getQueue(admin);
  const items = searchCatalogIndex(index, query);
  return withPhoto(items, await photosOrEmpty(catalogPhotos(admin, items)));
}

/**
 * Quita de la cola en memoria lo recién enlazado, sin recalcular todo.
 * Lo que queda de un grupo enlazado a medias se dejó fuera a propósito: ya no es una propuesta segura.
 */
function forgetVehicles(ids) {
  if (!cache) return;
  const gone = new Set(ids);
  for (const group of cache.groups) {
    if (group.vehicle_ids.some((id) => gone.has(id))) {
      group.vehicles = group.vehicles.filter((v) => !gone.has(v.id));
      group.vehicle_ids = group.vehicles.map((v) => v.id);
      group.user_count = new Set(group.vehicles.map((v) => v.owner).filter(Boolean)).size;
      if (group.confidence === 'high') group.confidence = 'review';
    }
  }
  cache.groups = cache.groups.filter((g) => g.vehicle_ids.length > 0);
}

/** Solo las columnas técnicas vacías del vehículo que la ficha puede rellenar. */
function specPatch(vehicle, catalogRow) {
  const current = Object.fromEntries(CATALOG_TECH_SPEC_COLUMNS.map((c) => [c, vehicle[c] ?? null]));
  const filled = fillEmptyTechSpecsFromCatalog(current, catalogRow);
  return Object.fromEntries(
    CATALOG_TECH_SPEC_COLUMNS.filter((c) => (filled[c] ?? null) !== current[c]).map((c) => [c, filled[c]]),
  );
}

/**
 * Enlaza vehículos a una ficha y rellena sus datos técnicos vacíos.
 * Nunca pisa un vehículo que ya tenga ficha.
 * @returns {Promise<number>} vehículos enlazados
 */
async function linkVehicles(admin, vehicleIds, catalogItemId) {
  const { data: item, error: itemError } = await admin
    .from('slot_catalog_items')
    .select(`id, ${CATALOG_TECH_SPEC_SELECT}`)
    .eq('id', catalogItemId)
    .maybeSingle();
  if (itemError) throw new Error(itemError.message);
  if (!item) {
    const err = new Error('Ficha de catálogo no encontrada.');
    err.statusCode = 404;
    throw err;
  }

  let updated = 0;
  for (let i = 0; i < vehicleIds.length; i += ID_CHUNK) {
    const { data: vehicles, error } = await admin
      .from('vehicles')
      .select(`id, ${CATALOG_TECH_SPEC_SELECT}`)
      .in('id', vehicleIds.slice(i, i + ID_CHUNK))
      .is('catalog_item_id', null);
    if (error) throw new Error(error.message);

    const batches = new Map();
    for (const vehicle of vehicles || []) {
      const patch = specPatch(vehicle, item);
      const key = JSON.stringify(patch);
      if (!batches.has(key)) batches.set(key, { patch, ids: [] });
      batches.get(key).ids.push(vehicle.id);
    }
    for (const { patch, ids } of batches.values()) {
      const { data: done, error: updateError } = await admin
        .from('vehicles')
        .update({ ...patch, catalog_item_id: item.id, updated_at: new Date().toISOString() })
        .in('id', ids)
        .is('catalog_item_id', null)
        .select('id');
      if (updateError) throw new Error(updateError.message);
      updated += (done || []).length;
    }
  }
  forgetVehicles(vehicleIds);
  return updated;
}

function resetQueueCache() {
  cache = null;
  pending = null;
}

module.exports = { listQueue, searchCatalog, linkVehicles, resetQueueCache };
