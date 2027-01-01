const { buildSearchIndex, editDistance, searchIndex } = require('../../lib/catalogSearch');

const BRANDS = ['Fly', 'Scalextric', 'SCX', 'Ninco', 'NSR', 'Slot.it', 'Team Slot', 'Scaleauto']
  .map((name) => ({ id: name, name }));

/** [referencia, fabricante, nombre, extras] */
const ITEMS = [
  ['A-1201', 'Fly', 'Renault 5 Turbo Montecarlo', { car_make: 'Renault', car_model: '5' }],
  ['12201', 'Team Slot', 'Renault 5 Maxi Turbo Ragnotti #8', { car_make: 'Renault', car_model: '5' }],
  ['12405', 'Team Slot', 'R5 Turbo Cup', {}],
  ['C124', 'SCX', 'Renault Clio Rallye #5', { car_make: 'Renault', car_model: 'Clio' }],
  ['50301', 'Ninco', 'Renault Megane Trophy', { car_make: 'Renault', car_model: 'Megane' }],
  ['50555', 'Ninco', 'Ford Fiesta R5 Rojo', { car_make: 'Ford', car_model: 'Fiesta' }],
  ['0135AW', 'NSR', 'Audi R8 LMS AW', { car_make: 'Audi', car_model: 'R8' }],
  ['CA02A', 'Slot.it', 'Porsche 956 KH', { car_make: 'Porsche', car_model: '956' }],
  ['SC-6021', 'Scaleauto', 'Porsche 911 GT3 RSR', { car_make: 'Porsche', car_model: '911' }],
  ['U10911', 'SCX', 'Porsche 917 K #20', { car_make: 'Porsche', car_model: '917', ean: '8436572913332' }],
  ['C4034', 'Scalextric', 'Citroën C4 WRC', { car_make: 'Citroën', car_model: 'C4' }],
  ['C5000', 'Scalextric', 'VW Golf GTI', { car_make: 'Volkswagen', car_model: 'Golf' }],
].map(([reference, manufacturer_id, model_name, extra]) => ({
  id: reference, reference, manufacturer_id, model_name, ...extra,
}));

const index = buildSearchIndex({
  items: ITEMS,
  brands: BRANDS,
  aliases: [{ catalog_item_id: 'U10911', alias_reference: 'A10068X300', ean: '8412345678905' }],
});

const refs = (q, options) => searchIndex(index, q, options).hits.map((h) => h.doc.item.reference);

describe('catalogSearch', () => {
  test('«Renault 5» devuelve todos los Renault 5 y ningún otro Renault', () => {
    expect(refs('Renault 5').sort()).toEqual(['12201', '12405', 'A-1201']);
    expect(refs('renault r5').sort()).toEqual(['12201', '12405', 'A-1201']);
  });

  test('fabricante + marca + modelo, en cualquier orden', () => {
    expect(refs('Fly Renault 5')).toEqual(['A-1201']);
    expect(refs('renault 5 fly')).toEqual(['A-1201']);
    expect(refs('renault 5 team slot').sort()).toEqual(['12201', '12405']);
    expect(refs('slot.it porsche')).toEqual(['CA02A']);
    expect(refs('slotit 956')).toEqual(['CA02A']);
  });

  test.each([
    ['SC-6021'], ['sc6021'], ['sc 6021'], ['6021'], ['Scaleauto SC 6021'], ['ref. 6021'], ['porsche 6021'],
  ])('encuentra la referencia escrita como «%s»', (q) => {
    expect(refs(q)).toEqual(['SC-6021']);
  });

  test('referencias alternativas y códigos de barras', () => {
    expect(refs('A10068X300')).toEqual(['U10911']);
    expect(refs('8436572913332')).toEqual(['U10911']);
    expect(refs('8412345678905')).toEqual(['U10911']);
  });

  test('un número del nombre va antes que el que solo aparece en la referencia', () => {
    expect(refs('911')[0]).toBe('SC-6021');
    expect(refs('Porsche 911')).toEqual(['SC-6021']);
  });

  test('tildes, palabras a medias, pegadas o separadas', () => {
    expect(refs('citroen c4')).toEqual(['C4034']);
    expect(refs('Citroën C 4')).toEqual(['C4034']);
    expect(refs('pors 911 gt 3')).toEqual(['SC-6021']);
    expect(refs('911gt3')).toEqual(['SC-6021']);
    expect(refs('porsche 91').sort()).toEqual(['SC-6021', 'U10911']);
  });

  test('sinónimos y colores en otros idiomas', () => {
    expect(refs('volkswagen golf')).toEqual(['C5000']);
    expect(refs('vw golf')).toEqual(['C5000']);
    expect(refs('ford fiesta red')).toEqual(['50555']);
  });

  test('corrige erratas solo si la palabra no existe en el catálogo', () => {
    expect(refs('Renualt 5').sort()).toEqual(['12201', '12405', 'A-1201']);
    expect(refs('porche 956')).toEqual(['CA02A']);
    expect(editDistance('renualt', 'renault', 1)).toBe(1);
  });

  test('dorsal con almohadilla', () => {
    expect(refs('renault #8')).toEqual(['12201']);
    expect(refs('porsche #20')).toEqual(['U10911']);
  });

  test('Scalextric y SCX solo se mezclan si con la marca escrita no hay nada', () => {
    expect(refs('scalextric')).toEqual(['C4034', 'C5000']);
    expect(refs('scalextric porsche 917')).toEqual(['U10911']);
  });

  test('si falla una palabra de tres o más, avisa de que son parecidas', () => {
    const { hits, partial } = searchIndex(index, 'ninco renault 5 zzzz');
    expect(hits).toEqual([]);
    expect(partial).toBe(false);
    const near = searchIndex(index, 'audi r8 zzzz');
    expect(near.partial).toBe(true);
    expect(near.hits.map((h) => h.doc.item.reference)).toEqual(['0135AW']);
  });

  test('sin resultados, vacío y signos sueltos', () => {
    expect(refs('zzzz')).toEqual([]);
    expect(refs('')).toEqual([]);
    expect(refs('  %% ')).toEqual([]);
  });

  test('el filtro se aplica antes de elegir coincidencias', () => {
    expect(refs('renault 5', { filter: (d) => d.manufacturer === 'Fly' })).toEqual(['A-1201']);
  });
});
