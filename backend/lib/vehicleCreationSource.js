'use strict';

const VEHICLE_CREATION_SOURCES = Object.freeze([
  'manual',
  'catalog',
  'barcode_scan',
  'import',
  'api',
]);

const CREATION_SOURCE_SET = new Set(VEHICLE_CREATION_SOURCES);

/**
 * Valores que el cliente puede enviar en POST /api/vehicles.
 * `import` solo lo fija el endpoint de importación.
 */
const POST_VEHICLE_CREATION_SOURCES = Object.freeze([
  'manual',
  'catalog',
  'barcode_scan',
  'api',
]);

const POST_CREATION_SOURCE_SET = new Set(POST_VEHICLE_CREATION_SOURCES);

function unwrapScalar(value) {
  if (value == null) return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const inner = unwrapScalar(item);
      if (inner) return inner;
    }
    return null;
  }
  const t = String(value).trim();
  if (!t || t === 'null' || t === 'undefined') return null;
  return t;
}

/**
 * @param {unknown} raw
 * @param {{ omittedDefault?: string|null, allowed?: Set<string> }} [opts]
 * @returns {{ value: string|null, error?: string }}
 */
function parseVehicleCreationSource(raw, opts = {}) {
  const omittedDefault = Object.prototype.hasOwnProperty.call(opts, 'omittedDefault')
    ? opts.omittedDefault
    : 'manual';
  const allowed = opts.allowed || CREATION_SOURCE_SET;
  const first = unwrapScalar(raw);
  if (!first) return { value: omittedDefault };
  if (allowed.has(first)) return { value: first };
  return { error: 'creation_source no válido' };
}

function parsePostVehicleCreationSource(raw) {
  return parseVehicleCreationSource(raw, {
    omittedDefault: 'manual',
    allowed: POST_CREATION_SOURCE_SET,
  });
}

module.exports = {
  VEHICLE_CREATION_SOURCES,
  POST_VEHICLE_CREATION_SOURCES,
  parseVehicleCreationSource,
  parsePostVehicleCreationSource,
};
