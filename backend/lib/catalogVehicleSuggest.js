'use strict';

const { looksLikeCatalogReference, fieldsForCatalogSearch } = require('./vehicleFieldSwap');
const { searchIndex } = require('./catalogSearch');
const { fetchRowsInOrder, getCatalogSearchIndex } = require('./catalogSearchStore');
const { CATALOG_TECH_SPEC_SELECT } = require('./catalogTechSpecs');

const SUGGEST_SELECT = [
  'id',
  'reference',
  'ean',
  'manufacturer_id',
  'manufacturer',
  'manufacturer_logo_url',
  'model_name',
  'vehicle_type',
  'traction',
  'motor_position',
  'commercial_release_year',
  'discontinued',
  'upcoming_release',
  'dorsal',
  'limited_edition',
  'limited_edition_total',
  'image_url',
  'car_make',
  'car_model',
  CATALOG_TECH_SPEC_SELECT,
].join(', ');

const MAX_SUGGESTIONS = 12;
const MIN_MODEL_LENGTH = 2;

const VARIANT_TOKENS = new Set([
  'aw',
  'sw',
  'r',
  'hs',
  'homeseries',
  'home',
  'series',
  'evo',
  'evo2',
  'evo3',
  'gt',
  'gt3',
  '4x4',
  '2wd',
  'awd',
  'le',
  'limited',
  'pro',
  'club',
]);

function trimStr(value) {
  return value == null ? '' : String(value).trim();
}

function normalize(value) {
  return trimStr(value).toLowerCase();
}

function isSearchableReference(ref) {
  const t = trimStr(ref);
  if (t.length >= 4) return true;
  return t.length >= 3 && looksLikeCatalogReference(t);
}

function shouldSearchCatalog(raw) {
  const fields = fieldsForCatalogSearch(raw);
  return isSearchableReference(fields.reference) || fields.model.length >= MIN_MODEL_LENGTH;
}

function tokenize(value) {
  return normalize(value)
    .split(/[^a-z0-9áéíóúüñ]+/i)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
}

function variantBits(item) {
  const bits = [];
  if (item.traction) bits.push(String(item.traction).trim());
  if (item.motor_position) bits.push(String(item.motor_position).trim());
  if (item.spec_system) bits.push(String(item.spec_system).trim());
  if (item.spec_body) bits.push(String(item.spec_body).trim());
  if (item.spec_color) bits.push(String(item.spec_color).trim());
  const nameTokens = tokenize(item.model_name).filter((t) => VARIANT_TOKENS.has(t));
  bits.push(...nameTokens.map((t) => t.toUpperCase()));
  const refSuffix = String(item.reference || '').match(/[A-Za-z]{1,6}$/);
  if (refSuffix && VARIANT_TOKENS.has(refSuffix[0].toLowerCase())) {
    bits.push(refSuffix[0].toUpperCase());
  }
  if (item.limited_edition) bits.push('LE');
  if (item.dorsal != null && String(item.dorsal).trim() !== '') bits.push(`#${String(item.dorsal).trim()}`);
  return [...new Set(bits.filter(Boolean))];
}

function coreGroupKey(item) {
  const mfg = normalize(item.manufacturer);
  if (item.car_make && item.car_model) {
    return `${mfg}|car:${normalize(item.car_make)}|${normalize(item.car_model)}`;
  }
  const nameTokens = tokenize(item.model_name).filter((t) => !VARIANT_TOKENS.has(t) && !/^\d+$/.test(t));
  const coreName = nameTokens.slice(0, 5).join(' ');
  const refBase = normalize(item.reference).replace(/[a-z]+$/i, '');
  if (coreName.length >= 4) return `${mfg}|name:${coreName}`;
  if (refBase.length >= 4) return `${mfg}|ref:${refBase}`;
  return `id:${item.id}`;
}

function uniqueBitsInGroup(items) {
  const counts = new Map();
  const perItem = items.map((item) => variantBits(item));
  for (const bits of perItem) {
    for (const bit of bits) {
      counts.set(bit, (counts.get(bit) || 0) + 1);
    }
  }
  return items.map((item, i) => {
    const distinctive = perItem[i].filter((bit) => counts.get(bit) !== items.length);
    return { ...item, variant_bits: distinctive.length ? distinctive : perItem[i] };
  });
}

function groupCatalogVariants(items) {
  const buckets = new Map();
  for (const item of items) {
    const key = coreGroupKey(item);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(item);
  }
  const groups = [];
  for (const [key, members] of buckets.entries()) {
    const decorated = uniqueBitsInGroup(members);
    groups.push({
      key,
      variant_group: members.length > 1,
      items: decorated,
    });
  }
  groups.sort((a, b) => {
    const aScore = Math.max(...a.items.map((i) => i.score || 0));
    const bScore = Math.max(...b.items.map((i) => i.score || 0));
    return bScore - aScore;
  });
  const flat = groups.flatMap((g) => g.items);
  return { groups, items: flat };
}

/** Fabricante y modelo juntos; si el fabricante no encaja, solo el modelo. */
function searchByName(index, { manufacturer, model }) {
  const both = searchIndex(index, `${manufacturer} ${model}`);
  if (!manufacturer || (both.hits.length && !both.partial)) return both.hits;
  const onlyModel = searchIndex(index, model);
  return onlyModel.hits.length && !onlyModel.partial ? onlyModel.hits : both.hits;
}

async function suggestCatalogItemsForVehicle(sb, rawFields = {}) {
  const fields = fieldsForCatalogSearch(rawFields);
  if (!shouldSearchCatalog(fields)) {
    return { items: [], groups: [], total: 0, swapped: fields.swapped };
  }

  const index = await getCatalogSearchIndex(sb);
  const scores = new Map();
  const add = (hits) => {
    for (const { doc, score } of hits) {
      scores.set(doc.item.id, (scores.get(doc.item.id) || 0) + score);
    }
  };
  if (isSearchableReference(fields.reference)) add(searchIndex(index, fields.reference).hits);
  if (fields.model.length >= MIN_MODEL_LENGTH) add(searchByName(index, fields));

  const top = [...scores].sort((a, b) => b[1] - a[1]).slice(0, MAX_SUGGESTIONS);
  const rows = await fetchRowsInOrder(sb, SUGGEST_SELECT, top.map(([id]) => id));
  const grouped = groupCatalogVariants(rows.map((row) => ({ ...row, score: scores.get(row.id) })));
  return { ...grouped, total: scores.size, swapped: fields.swapped };
}

module.exports = {
  SUGGEST_SELECT,
  shouldSearchCatalog,
  variantBits,
  groupCatalogVariants,
  suggestCatalogItemsForVehicle,
};
