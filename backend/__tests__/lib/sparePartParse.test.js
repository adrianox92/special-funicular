const { sparePartFromHit } = require('../../lib/sparePartParse');

const parse = (sku, name, type = null, extra = {}) => sparePartFromHit({ sku, name, ...extra }, type);

describe('sparePartFromHit', () => {
  test('piñón con dientes, marca por prefijo y entidades HTML', () => {
    expect(parse('SIPI6510E', 'Pi&ntilde;on 10 D diam 6,5 mm Ergal (x 1)', 'pinion')).toMatchObject({
      reference_code: 'SIPI6510E', name: 'Piñon 10 D diam 6,5 mm Ergal (x 1)', brand: 'Slot.it', category: 'pinion', teeth: 10,
    });
  });

  test.each([
    ['Corona Z34 x 17,5 Ø Sidewinder Azul', 34],
    ['Corona 24 Inline aluminio 3/32 equilibrada', 24],
    ['Corona transversal Ergal 34 dientes · 3/32 · Ø17,5 mm', 34],
    ['Corona de 25 y 27 en linea', null],
    ['Corona Cónica 25/15 Dientes', null],
  ])('dientes de «%s»', (name, teeth) => {
    expect(parse('X1000', name).teeth).toBe(teeth);
  });

  test.each([
    ['Motor SC-27 de 18000 Rpm. 0,22amp', 18000],
    ['Motor Junior 19,500Rpm 275 gr/cm 12v', 19500],
    ['Motor SPANISH KING EVO 19.5K', 19500],
    ['Motor M4 + Magnet doble eje', null],
  ])('rpm de «%s»', (name, rpm) => {
    expect(parse('X1000', name).rpm).toBe(rpm);
  });

  test('la primera palabra conocida manda sobre la sección de la tienda', () => {
    expect(parse('TT1704', '10xTornillos motor Torx', 'motor').category).toBe('tornillos');
    expect(parse('NSR1336B', 'Spanish Motor Support Grey', 'motor').category).toBeNull();
    expect(parse('X100', 'Super racing extraplanas (1 m)', 'trencillas').category).toBe('trencillas');
  });

  test('una llanta solo tiene categoría si el nombre dice el eje', () => {
    expect(parse('A100', 'Llanta trasera 16,9x10')).toMatchObject({ category: 'rear_rim', size: '16.9 x 10 mm' });
    expect(parse('A101', 'Llanta 16,9x10')).toMatchObject({ category: null, size: '16.9 x 10 mm' });
    expect(parse('A102', 'Llanta Del/Tras Mini').category).toBeNull();
  });

  test('las tiendas escriben la misma referencia de formas distintas', () => {
    const code = (sku) => parse(sku, 'Corona 31d').reference_code;
    expect(code('Ref: SP072431')).toBe(code('SLP-072431'));
    expect(code('RC-SWGA1628E')).toBe(code('RCSWGA1628E'));
    expect(code('CXM222')).toBe(code('M222'));
  });

  test('un número sin marca no identifica la pieza', () => {
    expect(parse('3032', 'Motor King')).toBeNull();
    expect(parse('3032', 'Motor King NSR').reference_code).toBe('NSR3032');
  });

  test('una pieza para otra marca no es de esa marca', () => {
    expect(parse('KS100', 'Chasis 3D para NSR').brand).toBeNull();
  });

  test('sin referencia o sin nombre no hay ficha', () => {
    expect(parse('', 'Trencillas 1 m')).toBeNull();
    expect(parse('JV2008', '')).toBeNull();
    expect(sparePartFromHit(null)).toBeNull();
  });

  test('quita la referencia repetida al principio del nombre', () => {
    expect(parse('NSR7408', 'NSR7408 Hard Steel Pinion 8t').name).toBe('Hard Steel Pinion 8t');
  });
});
