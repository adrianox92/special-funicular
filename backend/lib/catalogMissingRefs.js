'use strict';

/**
 * Detecta, entre los vehículos sin enlazar, las referencias que parecen reales
 * y que el catálogo no tiene. Recibe los grupos ya puntuados por catalogLinkMatcher.
 */

const { cleanReference, compact } = require('./catalogLinkMatcher');

const MIN_LENGTH = 3;
const MAX_LENGTH = 16;
/** Con menos cifras, solo cuenta si la marca usa ese formato o la tienen varios usuarios. */
const ENOUGH_DIGITS = 4;
/** Fichas de la misma marca que deben compartir formato para darlo por suyo. */
const MIN_BRAND_EXAMPLES = 2;

/** Coincidencias por referencia: la ficha ya existe, aunque esté escrita de otra forma. */
const REFERENCE_REASONS = new Set([
  'ref_exact', 'ref_alias', 'ean', 'ref_prefix', 'ref_suffix', 'ref_variant', 'ref_in_name',
]);

/** «AV52802» → «aa99999»: el dibujo de la referencia, sin su valor. */
function shapeOf(ref) {
  return ref.replace(/[a-z]/g, 'a').replace(/\d/g, '9');
}

function buildBrandProfiles(items, brands) {
  const profiles = new Map();
  const profileOf = (name, id) => {
    const key = compact(name);
    if (!key) return null;
    if (!profiles.has(key)) profiles.set(key, { manufacturer_id: id, shapes: new Map() });
    return profiles.get(key);
  };
  for (const brand of brands) profileOf(brand.name, brand.id);
  for (const item of items) {
    const profile = profileOf(item.manufacturer, item.manufacturer_id);
    const shape = shapeOf(compact(item.reference));
    if (profile && shape) profile.shapes.set(shape, (profile.shapes.get(shape) || 0) + 1);
  }
  return profiles;
}

/** Descarta lo que se escribe en el campo sin ser una referencia. */
function isPlausibleReference(group) {
  const raw = cleanReference(group.reference);
  const ref = compact(raw);
  if (ref.length < MIN_LENGTH || ref.length > MAX_LENGTH) return false;
  if (!/\d/.test(ref) || raw.split(/\s+/).length > 3) return false;
  if (/^(?:19|20)\d\d$/.test(ref)) return false; // un año
  if (/^\d{12,14}$/.test(ref)) return false; // un código de barras
  if (/^(\d)\1+$/.test(ref)) return false; // 1111
  if (/^1[/:]\d{2}$/.test(raw)) return false; // una escala
  return ref !== compact(group.model) && ref !== compact(group.dorsal);
}

/**
 * @returns {null | { manufacturer_id: string|null, reasons: string[] }}
 *   null si no parece una referencia o si el catálogo ya la tiene.
 */
function detectMissingReference(profiles, group) {
  if (group.missing_reference || !isPlausibleReference(group)) return null;
  if (group.candidates.some((c) => c.reasons.some((r) => REFERENCE_REASONS.has(r)))) return null;

  const ref = compact(group.reference);
  const profile = profiles.get(compact(group.manufacturer));
  const reasons = [];
  if ((profile?.shapes.get(shapeOf(ref)) || 0) >= MIN_BRAND_EXAMPLES) reasons.push('brand_format');
  if (group.user_count >= 2) reasons.push('several_users');
  if (!reasons.length && (ref.match(/\d/g) || []).length < ENOUGH_DIGITS) return null;
  return { manufacturer_id: profile?.manufacturer_id ?? null, reasons };
}

module.exports = { buildBrandProfiles, detectMissingReference };
