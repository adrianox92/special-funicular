import { buildCatalogDatasheet, pickDatasheetHighlights } from '../../utils/catalogDatasheet';

const catalog = require('../../i18n/locales/es/catalog.json');

const t = (key, vars = {}) =>
  String(key.split('.').reduce((acc, part) => acc?.[part], catalog) ?? vars.defaultValue ?? key).replace(
    /\{\{(\w+)\}\}/g,
    (_, name) => vars[name] ?? '',
  );

function rowsOf(item, group) {
  const found = buildCatalogDatasheet(item, t).find((g) => g.key === group);
  return Object.fromEntries((found?.rows || []).map((row) => [row.label, row.value]));
}

describe('buildCatalogDatasheet', () => {
  test('solo devuelve filas y grupos con datos', () => {
    const groups = buildCatalogDatasheet(
      { reference: 'A1', ean: ' ', manufacturer: 'Ninco', limited_edition: false, discontinued: false },
      t,
    );
    expect(groups.map((g) => g.key)).toEqual(['model']);
    expect(groups[0].rows.map((r) => r.key)).toEqual(['reference', 'manufacturer']);
  });

  test('EAN, año y tirada van en Modelo', () => {
    expect(
      rowsOf(
        {
          reference: 'A1',
          ean: '8400000000017',
          commercial_release_year: 2021,
          limited_edition: true,
          limited_edition_total: 500,
        },
        'model',
      ),
    ).toMatchObject({
      EAN: '8400000000017',
      'Año de comercialización': '2021',
      'Edición limitada': '500 unidades',
    });
    expect(rowsOf({ limited_edition: true }, 'model')).toEqual({ 'Edición limitada': 'Sí' });
  });

  test('pasa la unidad de la etiqueta al valor y usa la vía legada como eje', () => {
    expect(rowsOf({ spec_length_mm: '128.00', spec_weight_g: 72, spec_front_track_mm: 50 }, 'measures')).toEqual({
      Longitud: '128 mm',
      'Eje delantero': '50 mm',
      Peso: '72 g',
    });
  });

  test('tracción y posición del motor salen una sola vez; sin imán es un dato', () => {
    const groups = buildCatalogDatasheet(
      { traction: 'Trasera', motor_position: 'inline', spec_magnet: false, spec_front_lights: false },
      t,
    );
    expect(groups.flatMap((g) => g.rows).map((r) => [r.key, r.value])).toEqual([
      ['motor_position', 'En línea'],
      ['traction', t('values.traction.Trasera', { defaultValue: 'Trasera' })],
      ['spec_magnet', 'No'],
    ]);
  });

  test('el resumen respeta el orden y omite lo que falta', () => {
    const groups = buildCatalogDatasheet({ spec_length_mm: 128, spec_motor: '21.500 rpm', spec_height_mm: 33 }, t);
    expect(pickDatasheetHighlights(groups).map((r) => r.key)).toEqual(['spec_motor', 'spec_length_mm']);
  });
});
