const {
  buildCatalogIndex,
  groupVehicles,
  matchVehicle,
  searchCatalogIndex,
} = require('../../lib/catalogLinkMatcher');

const item = (id, manufacturer, reference, model_name, extra = {}) => ({
  id, manufacturer, manufacturer_id: `b-${manufacturer}`, reference, model_name, ...extra,
});

const index = buildCatalogIndex({
  items: [
    item('nin-911', 'Ninco', '50615', 'Porsche 911 GT3 Repsol', { car_make: 'Porsche', car_model: '911', dorsal: '7' }),
    item('nin-911b', 'Ninco', '50616', 'Porsche 911 GT3 Vodafone', { car_make: 'Porsche', car_model: '911', dorsal: '12' }),
    item('nin-clio', 'Ninco', '50520', 'Renault Clio Super 1600', { car_make: 'Renault', car_model: 'Clio' }),
    item('car-merc', 'Carrera', '20027131', 'Mercedes C DTM 2006 red', { car_make: 'Mercedes' }),
    item('car-audi', 'Carrera', '20027500', 'Audi R8 LMS', { car_make: 'Audi', car_model: 'R8' }),
    item('avt-audi', 'Avant Slot', 'AV52802', 'Audi R10 Le Mans', { car_make: 'Audi', ean: '8436037528021' }),
    item('fly-x', 'Fly', '50615', 'Lola T70 Coupe', { car_make: 'Lola', car_model: 'T70' }),
    item('slt-956', 'Slot.it', 'CA02A', 'Porsche 956 Rothmans', { car_make: 'Porsche', car_model: '956' }),
  ],
  aliases: [{ catalog_item_id: 'nin-clio', alias_reference: 'N-CLIO1' }],
  brands: [{ id: 'b-Avant Slot', reference_prefix: 'AV' }],
});

const best = (fields) => {
  const { confidence, candidates } = matchVehicle(index, fields);
  return [confidence, candidates[0]?.id ?? null];
};

describe('matchVehicle', () => {
  test.each([
    ['referencia y marca', { manufacturer: 'ninco', reference: ' 50615 ', model: 'Porsche' }, ['high', 'nin-911']],
    ['misma referencia en dos marcas: decide la marca', { manufacturer: 'Fly', reference: '50615', model: 'Lola T70' }, ['high', 'fly-x']],
    ['separadores distintos', { manufacturer: 'Slot it', reference: 'CA-02 a', model: 'Porsche 956' }, ['high', 'slt-956']],
    ['alias', { manufacturer: 'Ninco', reference: 'N-Clio1', model: 'Renault Clio' }, ['high', 'nin-clio']],
    ['prefijo de marca', { manufacturer: 'Avant Slot', reference: '52802', model: 'Audi R10' }, ['high', 'avt-audi']],
    ['EAN como referencia', { manufacturer: 'Avant Slot', reference: '8436037528021', model: 'Audi' }, ['high', 'avt-audi']],
    ['final de referencia y nombre', { manufacturer: 'Carrera', reference: '27131', model: 'Mercedes C DTM 2006 rojo' }, ['high', 'car-merc']],
    ['sin referencia, nombre completo', { manufacturer: 'Ninco', reference: '', model: 'Porsche 911 GT 3 Repsol' }, ['high', 'nin-911']],
    ['sin referencia y con errata', { manufacturer: 'Ninco', reference: null, model: 'Posche 911 GT3 Repsol' }, ['high', 'nin-911']],
    ['referencia escrita en el modelo', { manufacturer: 'Ninco', reference: '-', model: 'Renault Clio 50520' }, ['high', 'nin-clio']],
  ])('%s', (_name, fields, expected) => {
    expect(best(fields)).toEqual(expected);
  });

  test('sin referencia y con varias decoraciones posibles, se queda en revisión', () => {
    const result = matchVehicle(index, { manufacturer: 'Ninco', model: 'Porsche 911 GT3' });
    expect(result.confidence).toBe('review');
    expect(result.candidates.map((c) => c.id).sort()).toEqual(['nin-911', 'nin-911b']);
  });

  test('el dorsal desempata entre decoraciones', () => {
    expect(best({ manufacturer: 'Ninco', model: 'Porsche 911 GT3', dorsal: '12' })[1]).toBe('nin-911b');
    expect(best({ manufacturer: 'Ninco', model: 'Porsche 911 GT3 #7' })[1]).toBe('nin-911');
  });

  test('misma referencia pero otro coche no se da por seguro', () => {
    const result = matchVehicle(index, { manufacturer: 'Ninco', reference: '50520', model: 'Ferrari Testarossa' });
    expect(result.confidence).toBe('review');
    expect(result.candidates[0].reasons).toContain('name_conflict');
  });

  test('referencia rellena que no existe: el nombre solo no basta', () => {
    expect(best({ manufacturer: 'Ninco', reference: '59999', model: 'Porsche 911 GT3 Repsol' })[0]).toBe('review');
  });

  test('no propone fichas de otra marca de slot solo por el nombre', () => {
    expect(best({ manufacturer: 'Fly', model: 'Renault Clio Super 1600' })).toEqual(['none', null]);
  });

  test('nada parecido', () => {
    expect(best({ manufacturer: 'Ninco', model: 'Tractor' })).toEqual(['none', null]);
  });
});

describe('groupVehicles', () => {
  test('incluye los que no tienen referencia y los agrupa por marca y modelo', () => {
    const groups = groupVehicles([
      { id: '1', user_id: 'a', manufacturer: 'Ninco', model: 'Porsche 911', reference: null },
      { id: '2', user_id: 'b', manufacturer: 'ninco ', model: 'PORSCHE  911', reference: ' ' },
      { id: '3', user_id: 'b', manufacturer: 'Ninco', model: 'Porsche 911', reference: 'N/A' },
      { id: '4', user_id: 'b', manufacturer: 'Ninco', model: 'Porsche', reference: '50-615' },
      { id: '5', user_id: 'b', manufacturer: 'Ninco', model: 'Porsche GT3', reference: '50615' },
    ]);
    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({ missing_reference: true, reference: null, user_count: 2, vehicle_ids: ['1', '2', '3'] });
    expect(groups[0].vehicles.map((v) => [v.id, v.owner])).toEqual([['1', 1], ['2', 2], ['3', 2]]);
    expect(groups[1]).toMatchObject({ missing_reference: false, vehicle_ids: ['4', '5'] });
  });

  test('corrige modelo y referencia intercambiados', () => {
    const [group] = groupVehicles([
      { id: '1', user_id: 'a', manufacturer: 'Ninco', model: '50615', reference: 'Porsche 911 GT3' },
    ]);
    expect(group).toMatchObject({ reference: '50615', model: 'Porsche 911 GT3' });
  });
});

test('searchCatalogIndex busca por palabras y pone primero la referencia exacta', () => {
  expect(searchCatalogIndex(index, 'ninco repsol').map((c) => c.id)).toEqual(['nin-911']);
  expect(searchCatalogIndex(index, '50615')).toHaveLength(2);
  expect(searchCatalogIndex(index, 'a')).toEqual([]);
});
