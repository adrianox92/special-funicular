'use strict';

/** Errores que se ven en los datos del catálogo, sin IA: fichas repetidas y valores imposibles. */

const { normalizeCode } = require('./shopAdapters/productParse');

/** Márgenes amplios: caben una moto a 1/32 y un camión a 1/24. */
const LIMITS = [
  ['spec_length_mm', 'La longitud', 40, 450, 'mm'],
  ['spec_wheelbase_mm', 'La batalla', 20, 300, 'mm'],
  ['spec_height_mm', 'La altura', 10, 200, 'mm'],
  ['spec_weight_g', 'El peso', 10, 900, 'g'],
];
/** Cada una de estas medidas tiene que ser menor que la longitud. */
const SHORTER_THAN_LENGTH = [
  ['spec_wheelbase_mm', 'La batalla'],
  ['spec_height_mm', 'La altura'],
  ['spec_front_track_mm', 'El ancho de vía delantero'],
  ['spec_rear_track_mm', 'El ancho de vía trasero'],
];

const measure = (item, field) => {
  const value = item[field] == null || item[field] === '' ? NaN : Number(item[field]);
  return Number.isFinite(value) ? value : null;
};
const show = (value) => String(value).replace('.', ',');

function dataIssues(item, currentYear) {
  const issues = [];
  const add = (key, detail) => issues.push({
    catalog_item_id: item.id, kind: 'data', issue_key: key, detail, other_item_id: null,
  });
  const length = measure(item, 'spec_length_mm');
  for (const [field, label] of SHORTER_THAN_LENGTH) {
    const value = measure(item, field);
    if (length != null && value != null && value >= length) {
      add(`${field}:${value}/${length}`, `${label} (${show(value)} mm) no puede ser mayor o igual que la longitud (${show(length)} mm).`);
    }
  }
  for (const [field, label, min, max, unit] of LIMITS) {
    const value = measure(item, field);
    if (value != null && (value < min || value > max)) {
      add(`${field}:${value}`, `${label} (${show(value)} ${unit}) no parece de un coche de slot.`);
    }
  }
  const year = measure(item, 'commercial_release_year');
  if (year != null && (year < 1955 || year > currentYear + 1)) {
    add(`year:${year}`, `El año de salida (${year}) no parece correcto.`);
  }
  return issues;
}

/** Fichas de una marca con la misma referencia escrita de otra forma, o con el mismo código de barras. */
function duplicateIssues({ items, aliases }) {
  const itemById = new Map(items.map((item) => [item.id, item]));
  const owners = new Map();
  const pairs = new Map();
  const claim = (key, item, detail) => {
    const owner = owners.get(key);
    if (!owner) owners.set(key, item);
    else if (owner.id !== item.id) {
      const pair = [owner.id, item.id].sort().join('/');
      if (!pairs.has(pair)) {
        pairs.set(pair, {
          catalog_item_id: item.id, kind: 'duplicate', issue_key: pair, detail, other_item_id: owner.id,
        });
      }
    }
  };
  const claimReference = (item, reference) => {
    const code = normalizeCode(reference);
    if (code) claim(`${item.manufacturer_id}:${code}`, item, 'Las dos fichas tienen la misma marca y referencia.');
  };
  const claimEan = (item, ean) => {
    const digits = String(ean || '').replace(/\D/g, '').replace(/^0+/, '');
    if (digits.length >= 11) claim(`ean:${digits}`, item, 'Las dos fichas tienen el mismo código de barras.');
  };
  for (const item of items) claimReference(item, item.reference);
  for (const item of items) claimEan(item, item.ean);
  for (const alias of aliases) {
    const item = itemById.get(alias.catalog_item_id);
    if (!item) continue;
    claimReference(item, alias.alias_reference);
    claimEan(item, alias.ean);
  }
  return [...pairs.values()];
}

/** @returns {object[]} filas para `slot_catalog_issues` */
function findDataIssues(catalog, now = new Date()) {
  const year = now.getFullYear();
  return [...duplicateIssues(catalog), ...catalog.items.flatMap((item) => dataIssues(item, year))];
}

module.exports = { findDataIssues };
