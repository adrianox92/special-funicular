const { cleanName, findMissingCars } = require('../../lib/catalogNewsMatch');

const brands = [{ id: 'avant', name: 'Avant Slot' }, { id: 'sc', name: 'Scaleauto' }];
const item = (id, reference, manufacturer_id, model_name, extra = {}) => ({
  id, reference, manufacturer_id, model_name, ean: null, dorsal: null,
  manufacturer: brands.find((b) => b.id === manufacturer_id).name, ...extra,
});
const catalog = {
  brands,
  aliases: [{ catalog_item_id: 'a1', alias_reference: 'AV-99001', ean: null }],
  items: [
    item('a1', 'AV51505', 'avant', 'Opel Manta Serviá Rally Montecarlo 1984'),
    item('a2', 'AV50001', 'avant', 'Porsche 997', { ean: '8430000000017' }),
    ...[3, 4, 5].map((n) => item(`a${n}`, `AV5000${n}`, 'avant', `Coche ${n}`)),
    ...[1, 2, 3, 4, 5].map((n) => item(`s${n}`, `SC-600${n}`, 'sc', `Otro ${n}`)),
  ],
};
const product = (sku, name, shop = 'Evotec', extra = {}) => ({
  shop, hit: { sku, name, productUrl: `https://${shop}.es/${sku}`, price: 50, inStock: true, ...extra },
});
const find = (products, known) => findMissingCars(products, catalog, known);

describe('catalogNewsMatch', () => {
  test('no propone lo que ya está por referencia, alias o código de barras', async () => {
    expect(await find([
      product('av-51505', 'Opel Manta'),
      product('AV99001', 'Opel Manta'),
      product('XX77777', 'Porsche 997', 'Evotec', { gtin: '8430000000017' }),
    ])).toEqual([]);
  });

  test('junta la misma referencia de varias tiendas y deduce la marca', async () => {
    const rows = await find([
      product('AV52306', '296 GT3 - Dragon Speed'),
      product('AV-52306', 'Ferrari 296 GT3 - Dragon Speed', 'Ministry', { inStock: false }),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      reference_code: 'AV52306', reference: 'AV52306', manufacturer_id: 'avant',
      shop_name: 'Ferrari 296 GT3 - Dragon Speed',
    });
    expect(rows[0].shops.map((s) => [s.shop, s.in_stock])).toEqual([['Evotec', true], ['Ministry', false]]);
  });

  test('escribe la referencia como lo hace el catálogo con esa marca', async () => {
    const [row] = await find([product('SC6411', 'Porsche 963'), product('SC-6411', 'Porsche 963', 'Ministry')]);
    expect(row.reference).toBe('SC-6411');
  });

  test('une las letras que añade una tienda, también si ya se conocía la referencia', async () => {
    const rows = await find([product('SUH4261', 'Jaguar XJS'), product('H4261', 'Jaguar XJS Spa', 'Rocafort')]);
    expect(rows.map((r) => [r.reference_code, r.shops.length])).toEqual([['H4261', 2]]);
    const [known] = await find([product('SUH4261', 'Jaguar XJS')], new Set(['H4261']));
    expect(known.reference).toBe('H4261');
  });

  test('avisa si parece una ficha con otro prefijo', async () => {
    const [row] = await find([product('AS51505', 'Opel Manta 400 Rally Montecarlo 1984 Servia')]);
    expect(row.similar_item_id).toBe('a1');
  });

  test('descarta lo que no es una referencia', async () => {
    expect(await find([product('TS', 'Lancia Delta'), product('2024', 'Calendario'), product('', 'Nada')])).toEqual([]);
  });

  test('la tienda de una marca recupera su prefijo', async () => {
    const [row] = await find([{ ...product('54015', 'Lancia Delta S4'), brandCode: 'SRC' }]);
    expect(row.reference).toBe('SRC54015');
  });

  test('cleanName deja texto plano', () => {
    expect(cleanName(' CORU&Ntilde;A &quot;x&quot;  <b>72</b>&#039; ')).toBe('CORUÑA "x" 72 \'');
  });
});
