'use strict';

/**
 * Une dos fichas repetidas. La unión entera ocurre en Postgres (merge_slot_catalog_items):
 * aquí se prepara la comparación para el administrador y se limpia la foto que sobra.
 */

const { CATALOG_SPEC_COVERAGE_FIELDS } = require('./catalogSpecCoverageFields');
const { removeCatalogObjectByPublicUrl } = require('./catalogImageStorage');
const { countOnly, createQuery, httpError } = require('./catalogPhotoRun');
const { fetchRowsInOrder, markCatalogSearchStale } = require('./catalogSearchStore');

const MIGRATION = '20270102220000_catalog_merge_items.sql';
const { count, query } = createQuery('20270102180000_catalog_news_and_quality.sql');

const YES_NO = { true: 'Sí', false: 'No' };
const RIMS = { plastic: 'Plástico', aluminum: 'Aluminio', magnesium: 'Magnesio' };
const VALUES = {
  discontinued: YES_NO,
  upcoming_release: YES_NO,
  limited_edition: YES_NO,
  spec_magnet: YES_NO,
  spec_front_lights: YES_NO,
  spec_rear_lights: YES_NO,
  spec_front_rim: RIMS,
  spec_rear_rim: RIMS,
  spec_system: { analog: 'Analógico', digital: 'Digital' },
  motor_position: { inline: 'En línea', angular: 'Angular', transverse: 'Transversal' },
};
/** La referencia y la marca son las de la ficha que se queda; la edición limitada lleva su tirada. */
const FIELDS = [
  ['image_url', 'Foto'],
  ['model_name', 'Modelo'],
  ['dorsal', 'Dorsal'],
  ['vehicle_type', 'Tipo'],
  ['commercial_release_year', 'Año de salida'],
  ['ean', 'Código de barras'],
  ['limited_edition', 'Edición limitada'],
  ['discontinued', 'Descatalogado'],
  ['upcoming_release', 'Próximo lanzamiento'],
  ['traction', 'Tracción'],
  ['motor_position', 'Posición del motor'],
  ...CATALOG_SPEC_COVERAGE_FIELDS.map((field) => [field.key, field.label]),
  ['spec_front_lights', 'Luces delanteras'],
  ['spec_rear_lights', 'Luces traseras'],
  ['real_race_results_url', 'Enlace a resultados reales'],
  ['real_race_photos_url', 'Enlace a fotos reales'],
];

const isEmpty = (value) => value == null || String(value).trim() === '';

function show(item, field) {
  const value = item[field];
  if (isEmpty(value)) return null;
  const text = VALUES[field]?.[value] ?? String(value).trim();
  return field === 'limited_edition' && value && item.limited_edition_total
    ? `${text}, ${item.limited_edition_total} unidades`
    : text;
}

/** Datos que no coinciden, con el texto de cada ficha. Un hueco es null y se rellena solo. */
function compareItems(a, b) {
  return FIELDS
    .map(([field, label]) => ({ field, label, values: [show(a, field), show(b, field)] }))
    .filter(({ values }) => values[0] !== values[1]);
}

async function requireDuplicate(sb, issueId) {
  const { data: [issue] } = await query(
    sb.from('slot_catalog_issues').select('catalog_item_id, other_item_id').eq('id', issueId).eq('kind', 'duplicate'),
  );
  if (!issue?.other_item_id) throw httpError(404, 'Este aviso ya no existe');
  return [issue.catalog_item_id, issue.other_item_id];
}

async function mergeOptions(sb, issueId) {
  const ids = await requireDuplicate(sb, issueId);
  const [items, vehicles] = await Promise.all([
    fetchRowsInOrder(sb, '*', ids),
    Promise.all(ids.map((id) => count(sb.from('vehicles').select('id', countOnly).eq('catalog_item_id', id)))),
  ]);
  if (items.length !== 2) throw httpError(404, 'Una de las dos fichas ya no existe');
  const filled = items.map((item) => FIELDS.filter(([field]) => !isEmpty(item[field])).length);
  // Se propone la que usa más gente y, si empatan, la más completa.
  const second = vehicles[1] !== vehicles[0] ? vehicles[1] > vehicles[0] : filled[1] > filled[0];
  return {
    items: items.map((item, i) => ({
      id: item.id,
      reference: item.reference,
      manufacturer: item.manufacturer,
      model_name: item.model_name,
      dorsal: item.dorsal,
      image_url: item.image_url,
      vehicles: vehicles[i],
    })),
    suggested: items[second ? 1 : 0].id,
    fields: compareItems(...items),
  };
}

/** Borra la foto que ya no usa nadie. Si falla, la unión ya está hecha y solo queda un archivo suelto. */
async function removeUnusedImage(sb, url) {
  if (!url) return;
  try {
    if (await count(sb.from('slot_catalog_items').select('id', countOnly).eq('image_url', url))) return;
    const { error } = await removeCatalogObjectByPublicUrl(sb, url);
    if (error) throw error;
  } catch (e) {
    console.warn('[catalogMerge] foto sin borrar', e.message);
  }
}

/**
 * @param {string} issueId aviso de ficha repetida
 * @param {{ keep: string, take?: string[], userId?: string }} choice ficha que se queda y datos que
 *   se toman de la otra
 */
async function mergeDuplicate(sb, issueId, { keep, take = [], userId = null }) {
  const ids = await requireDuplicate(sb, issueId);
  if (!ids.includes(keep)) throw httpError(400, 'Elige una de las dos fichas del aviso');
  if (!Array.isArray(take) || take.some((field) => !FIELDS.some(([key]) => key === field))) {
    throw httpError(400, 'Dato desconocido');
  }
  const { data, error } = await sb.rpc('merge_slot_catalog_items', {
    p_keep: keep, p_drop: ids.find((id) => id !== keep), p_take: take, p_user: userId,
  });
  if (error?.code === 'PGRST202') throw httpError(503, `Falta aplicar la migración ${MIGRATION} en Supabase`);
  if (error) throw httpError(['P0001', 'P0002'].includes(error.code) ? 409 : 500, error.message);
  markCatalogSearchStale();
  await removeUnusedImage(sb, data.unused_image_url);
  return { vehicles: data.vehicles };
}

/** Ficha que sustituye a una que se unió a otra, o null. */
async function mergedInto(sb, id) {
  const { data } = await sb.from('slot_catalog_merges').select('kept_id').eq('dropped_id', id).maybeSingle();
  return data?.kept_id ?? null;
}

module.exports = { compareItems, mergeDuplicate, mergedInto, mergeOptions };
