'use strict';

/**
 * Única fuente de verdad de qué campos entran en los KPI de cobertura.
 * Añadir o quitar un campo es un cambio de código con test, no una migración.
 * spec_front_lights y spec_rear_lights quedan fuera: un vacío no es un dato pendiente.
 */
const CATALOG_SPEC_COVERAGE_FIELDS = [
  { key: 'spec_length_mm', label: 'Longitud', group: 'medidas', isKey: true },
  { key: 'spec_height_mm', label: 'Altura', group: 'medidas', isKey: true },
  { key: 'spec_wheelbase_mm', label: 'Wheelbase', group: 'medidas', isKey: true },
  { key: 'spec_motor', label: 'Motor', group: 'mecánica', isKey: true },
  { key: 'spec_pinion_gear', label: 'Piñón/corona', group: 'mecánica', isKey: true },
  { key: 'spec_scale', label: 'Escala', group: 'descriptivos' },
  { key: 'spec_system', label: 'Sistema', group: 'descriptivos' },
  { key: 'spec_color', label: 'Color', group: 'descriptivos' },
  { key: 'spec_body', label: 'Carrocería', group: 'descriptivos' },
  { key: 'spec_magnet', label: 'Imán', group: 'mecánica' },
  { key: 'spec_weight_g', label: 'Peso', group: 'medidas' },
  { key: 'spec_rear_wheels', label: 'Ruedas traseras', group: 'ruedas' },
  { key: 'spec_front_wheels', label: 'Ruedas delanteras', group: 'ruedas' },
  { key: 'spec_rear_axle_length_mm', label: 'Eje trasero (longitud)', group: 'ruedas' },
  { key: 'spec_front_axle_length_mm', label: 'Eje delantero (longitud)', group: 'ruedas' },
  { key: 'spec_front_rim', label: 'Llanta delantera', group: 'ruedas' },
  { key: 'spec_rear_rim', label: 'Llanta trasera', group: 'ruedas' },
  { key: 'spec_rear_track_mm', label: 'Vía trasera', group: 'ruedas' },
  { key: 'spec_front_track_mm', label: 'Vía delantera', group: 'ruedas' },
  { key: 'spec_rear_rim_diameter_mm', label: 'Diámetro llanta trasera', group: 'ruedas' },
  { key: 'spec_front_rim_diameter_mm', label: 'Diámetro llanta delantera', group: 'ruedas' },
];

const CATALOG_SPEC_COVERAGE_EXCLUDED = ['spec_front_lights', 'spec_rear_lights'];

function coverageFieldKeys() {
  return CATALOG_SPEC_COVERAGE_FIELDS.map((field) => field.key);
}

function coverageKeyFieldKeys() {
  return CATALOG_SPEC_COVERAGE_FIELDS.filter((field) => field.isKey).map((field) => field.key);
}

function coverageFieldByKey(key) {
  return CATALOG_SPEC_COVERAGE_FIELDS.find((field) => field.key === key) || null;
}

module.exports = {
  CATALOG_SPEC_COVERAGE_FIELDS,
  CATALOG_SPEC_COVERAGE_EXCLUDED,
  coverageFieldKeys,
  coverageKeyFieldKeys,
  coverageFieldByKey,
};
