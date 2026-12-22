const {
  VEHICLE_CREATION_SOURCES,
  parseVehicleCreationSource,
  parsePostVehicleCreationSource,
} = require('../../lib/vehicleCreationSource');

describe('parseVehicleCreationSource', () => {
  test('omite o vacío usa el default (manual)', () => {
    expect(parseVehicleCreationSource(undefined)).toEqual({ value: 'manual' });
    expect(parseVehicleCreationSource(null)).toEqual({ value: 'manual' });
    expect(parseVehicleCreationSource('')).toEqual({ value: 'manual' });
    expect(parseVehicleCreationSource('  ')).toEqual({ value: 'manual' });
  });

  test('acepta los cinco valores canónicos', () => {
    for (const source of VEHICLE_CREATION_SOURCES) {
      expect(parseVehicleCreationSource(source)).toEqual({ value: source });
    }
  });

  test('si Multer duplica el campo, usa el primero válido', () => {
    expect(parseVehicleCreationSource(['catalog', 'catalog'])).toEqual({ value: 'catalog' });
  });

  test('rechaza valores desconocidos, incluido mcp', () => {
    expect(parseVehicleCreationSource('mcp')).toEqual({ error: 'creation_source no válido' });
    expect(parseVehicleCreationSource('suggest')).toEqual({ error: 'creation_source no válido' });
    expect(parseVehicleCreationSource('foo')).toEqual({ error: 'creation_source no válido' });
  });

  test('omittedDefault null deja histórico sin adivinar', () => {
    expect(parseVehicleCreationSource(null, { omittedDefault: null })).toEqual({ value: null });
  });
});

describe('parsePostVehicleCreationSource', () => {
  test('POST no acepta import (solo el endpoint de importación)', () => {
    expect(parsePostVehicleCreationSource('import')).toEqual({
      error: 'creation_source no válido',
    });
  });

  test('POST acepta api, catalog, barcode_scan y manual', () => {
    expect(parsePostVehicleCreationSource('api')).toEqual({ value: 'api' });
    expect(parsePostVehicleCreationSource('catalog')).toEqual({ value: 'catalog' });
    expect(parsePostVehicleCreationSource('barcode_scan')).toEqual({ value: 'barcode_scan' });
    expect(parsePostVehicleCreationSource(undefined)).toEqual({ value: 'manual' });
  });
});
