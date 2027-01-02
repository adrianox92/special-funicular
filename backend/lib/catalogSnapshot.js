'use strict';

/** Catálogo entero con lo que necesitan las tareas diarias, leído una sola vez por ejecución. */

const PAGE_SIZE = 1000;
const ITEM_SELECT = `id, reference, ean, manufacturer_id, manufacturer, model_name, dorsal, car_make, car_model,
  commercial_release_year, spec_length_mm, spec_height_mm, spec_wheelbase_mm, spec_front_track_mm,
  spec_rear_track_mm, spec_weight_g`.replace(/\s+/g, ' ');

async function fetchAll(query, buildQuery) {
  const rows = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data } = await query(buildQuery().order('id', { ascending: true }).range(from, from + PAGE_SIZE - 1));
    rows.push(...data);
    if (data.length < PAGE_SIZE) return rows;
  }
}

async function loadCatalogSnapshot(sb, query) {
  const [items, aliases, brands] = await Promise.all([
    fetchAll(query, () => sb.from('slot_catalog_items_with_ratings').select(ITEM_SELECT)),
    fetchAll(query, () => sb.from('slot_catalog_item_aliases').select('id, catalog_item_id, alias_reference, ean')),
    fetchAll(query, () => sb.from('slot_catalog_brands').select('id, name, reference_prefix')),
  ]);
  return { items, aliases, brands };
}

module.exports = { fetchAll, loadCatalogSnapshot };
