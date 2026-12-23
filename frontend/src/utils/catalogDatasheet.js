import {
  formatTechSpecNumber,
  labelCatalogTechSpecRim,
  labelCatalogTechSpecSystem,
  resolveTechSpecAxleLengthMm,
} from '../data/catalogTechSpecs';
import { labelMotorPosition } from '../data/motorPosition';

const UNIT_SUFFIX = /\s*\((mm|g)\)$/;

function text(value) {
  const s = value == null ? '' : String(value).trim();
  return s || null;
}

/** «Longitud (mm)» + 128 → { label: 'Longitud', value: '128 mm' }. */
function measure(label, raw) {
  const value = formatTechSpecNumber(raw);
  if (value == null) return { label, value: null };
  const unit = label.match(UNIT_SUFFIX)?.[1];
  return unit
    ? { label: label.replace(UNIT_SUFFIX, ''), value: `${value} ${unit}` }
    : { label, value };
}

/**
 * Datos de la ficha pública agrupados (modelo, medidas, mecánica).
 * Solo devuelve filas con valor: nada de «—» ni de «No» en estados.
 * @param {object} item
 * @param {(key: string, opts?: object) => string} t — namespace `catalog`
 * @param {{ formatNumber?: (n: number) => string }} [opts]
 * @returns {{ key: string, rows: { key: string, label: string, value: string, mono?: boolean }[] }[]}
 */
export function buildCatalogDatasheet(item, t, { formatNumber = String } = {}) {
  if (!item) return [];
  const spec = (key) => t(`techSpecs.fields.${key}`);
  const num = (key, column, raw = item[column]) => ({ key: column, ...measure(spec(key), raw) });
  const txt = (key, column) => ({ key: column, label: spec(key), value: text(item[column]) });
  const field = (key, labelKey, value, extra) => ({ key, label: t(`detail.${labelKey}`), value, ...extra });
  const yes = t('detail.yes');
  const flag = (value) => (value === true ? yes : null);

  let limited = null;
  if (item.limited_edition) {
    const total = Number(item.limited_edition_total);
    limited = item.limited_edition_total != null && Number.isFinite(total) && total > 0
      ? t('detail.limitedUnits', { units: formatNumber(total) })
      : yes;
  }

  const groups = [
    {
      key: 'model',
      rows: [
        field('reference', 'fieldReference', text(item.reference), { mono: true }),
        field('ean', 'fieldEan', text(item.ean), { mono: true }),
        field('manufacturer', 'fieldBrand', text(item.manufacturer)),
        field('year', 'fieldYear', text(item.commercial_release_year)),
        field(
          'type',
          'fieldType',
          item.vehicle_type
            ? t(`values.vehicleTypes.${item.vehicle_type}`, { defaultValue: item.vehicle_type })
            : null,
        ),
        field('dorsal', 'fieldDorsal', text(item.dorsal)),
        txt('color', 'spec_color'),
        txt('body', 'spec_body'),
        field('limited', 'fieldLimited', limited),
        field('discontinued', 'fieldDiscontinued', flag(item.discontinued)),
        field('upcoming', 'fieldUpcoming', flag(item.upcoming_release)),
      ],
    },
    {
      key: 'measures',
      rows: [
        txt('scale', 'spec_scale'),
        num('lengthMm', 'spec_length_mm'),
        num('heightMm', 'spec_height_mm'),
        num('wheelbaseMm', 'spec_wheelbase_mm'),
        num('frontAxleLengthMm', 'spec_front_axle_length_mm', resolveTechSpecAxleLengthMm(item, 'front')),
        num('rearAxleLengthMm', 'spec_rear_axle_length_mm', resolveTechSpecAxleLengthMm(item, 'rear')),
        num('weightG', 'spec_weight_g'),
      ],
    },
    {
      key: 'mechanics',
      rows: [
        txt('motor', 'spec_motor'),
        field('motor_position', 'fieldMotor', item.motor_position ? labelMotorPosition(item.motor_position, t) : null),
        field(
          'traction',
          'fieldTraction',
          item.traction ? t(`values.traction.${item.traction}`, { defaultValue: item.traction }) : null,
        ),
        txt('pinionGear', 'spec_pinion_gear'),
        {
          key: 'spec_magnet',
          label: spec('magnet'),
          value: item.spec_magnet === true ? yes : item.spec_magnet === false ? t('detail.no') : null,
        },
        { key: 'spec_system', label: spec('system'), value: labelCatalogTechSpecSystem(item.spec_system, t) },
        txt('frontWheels', 'spec_front_wheels'),
        txt('rearWheels', 'spec_rear_wheels'),
        { key: 'spec_front_rim', label: spec('frontRim'), value: labelCatalogTechSpecRim(item.spec_front_rim, t) },
        { key: 'spec_rear_rim', label: spec('rearRim'), value: labelCatalogTechSpecRim(item.spec_rear_rim, t) },
        num('frontRimDiameterMm', 'spec_front_rim_diameter_mm'),
        num('rearRimDiameterMm', 'spec_rear_rim_diameter_mm'),
        { key: 'spec_front_lights', label: spec('frontLights'), value: flag(item.spec_front_lights) },
        { key: 'spec_rear_lights', label: spec('rearLights'), value: flag(item.spec_rear_lights) },
      ],
    },
  ];

  return groups
    .map((group) => ({ ...group, rows: group.rows.filter((row) => row.value != null && row.value !== '') }))
    .filter((group) => group.rows.length > 0);
}

const HIGHLIGHT_KEYS = [
  'spec_motor',
  'traction',
  'spec_weight_g',
  'spec_length_mm',
  'spec_magnet',
  'spec_pinion_gear',
];

/** Resumen junto a la foto: hasta 6 datos de conducción, en orden fijo. */
export function pickDatasheetHighlights(groups) {
  const byKey = new Map((groups || []).flatMap((group) => group.rows).map((row) => [row.key, row]));
  return HIGHLIGHT_KEYS.map((key) => byKey.get(key)).filter(Boolean);
}
