'use strict';

/** Modelo y referencia intercambiados al rellenar un coche a mano. */

function trimStr(value) {
  return value == null ? '' : String(value).trim();
}

function looksLikeCatalogReference(value) {
  const t = trimStr(value);
  if (t.length < 3 || t.length > 28) return false;
  if (/\s/.test(t)) return false;
  return /^[A-Za-z0-9][A-Za-z0-9._\-/]*$/.test(t) && /\d/.test(t);
}

function looksLikeVehicleName(value) {
  const t = trimStr(value);
  if (t.length < 8) return false;
  const words = t.split(/\s+/).filter(Boolean);
  return words.length >= 2 && /[A-Za-zÀ-ÿ]/.test(t);
}

function detectSwappedVehicleFields({ model, reference } = {}) {
  return looksLikeCatalogReference(model) && looksLikeVehicleName(reference);
}

function fieldsForCatalogSearch({ manufacturer, model, reference } = {}) {
  const mfg = trimStr(manufacturer);
  const modelTrim = trimStr(model);
  const refTrim = trimStr(reference);
  if (detectSwappedVehicleFields({ model, reference })) {
    return {
      manufacturer: mfg,
      model: refTrim,
      reference: modelTrim,
      swapped: true,
    };
  }
  if (looksLikeCatalogReference(modelTrim) && !refTrim) {
    return {
      manufacturer: mfg,
      model: '',
      reference: modelTrim,
      swapped: false,
    };
  }
  return {
    manufacturer: mfg,
    model: modelTrim,
    reference: refTrim,
    swapped: false,
  };
}

module.exports = {
  looksLikeCatalogReference,
  looksLikeVehicleName,
  detectSwappedVehicleFields,
  fieldsForCatalogSearch,
};
