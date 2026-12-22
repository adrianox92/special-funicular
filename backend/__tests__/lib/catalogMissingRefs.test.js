const { buildBrandProfiles, detectMissingReference } = require('../../lib/catalogMissingRefs');

const items = ['50615', '50616'].map((reference) => ({ reference, manufacturer: 'Ninco', manufacturer_id: 'nin' }))
  .concat(['CA02A', 'CA03B'].map((reference) => ({ reference, manufacturer: 'Slot.it', manufacturer_id: 'slt' })));
const profiles = buildBrandProfiles(items, [{ id: 'nsr', name: 'NSR' }]);

const group = (fields) => ({
  manufacturer: 'Ninco', model: 'Seat Ibiza', dorsal: null, user_count: 1, missing_reference: false, candidates: [], ...fields,
});
const detect = (fields) => detectMissingReference(profiles, group(fields));

describe('detectMissingReference', () => {
  test('reconoce el formato de la marca, también con separadores', () => {
    expect(detect({ reference: '50777' })).toEqual({ manufacturer_id: 'nin', reasons: ['brand_format'] });
    expect(detect({ manufacturer: 'Slot it', reference: 'CA-09 c' })).toEqual({
      manufacturer_id: 'slt', reasons: ['brand_format'],
    });
  });

  test('acepta marcas sin fichas o desconocidas si la referencia tiene cifras suficientes', () => {
    expect(detect({ manufacturer: 'NSR', reference: '0123AW' })).toEqual({ manufacturer_id: 'nsr', reasons: [] });
    expect(detect({ manufacturer: 'Marca nueva', reference: 'MN-1234' })).toEqual({ manufacturer_id: null, reasons: [] });
  });

  test('una referencia corta y rara cuenta si la tienen varios usuarios', () => {
    expect(detect({ reference: 'R12' })).toBeNull();
    expect(detect({ reference: 'R12', user_count: 2 })).toEqual({ manufacturer_id: 'nin', reasons: ['several_users'] });
  });

  test.each([
    ['sin cifras', { reference: 'Repsol' }],
    ['un año', { reference: '2014' }],
    ['un código de barras', { reference: '8436037528021' }],
    ['una escala', { reference: '1/32', user_count: 5 }],
    ['una frase', { reference: 'comprado en 2014 por 35 euros' }],
    ['cifra repetida', { reference: '11111' }],
    ['relleno', { reference: 'N/A' }],
    ['igual que el modelo', { reference: 'GT40 1968', model: 'GT40 1968' }],
    ['sin referencia', { reference: null, missing_reference: true }],
  ])('descarta %s', (_name, fields) => {
    expect(detect(fields)).toBeNull();
  });

  test('no la propone si el catálogo ya la tiene escrita de otra forma', () => {
    expect(detect({ reference: '50777', candidates: [{ reasons: ['ref_suffix', 'brand_same'] }] })).toBeNull();
    expect(detect({ reference: '50777', candidates: [{ reasons: ['ref_mismatch', 'name_same'] }] })).not.toBeNull();
  });
});
