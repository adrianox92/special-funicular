const fs = require('fs');
const path = require('path');
const { VEHICLE_TYPES, readCarNames } = require('../../lib/catalogNewsReader');

const rows = [
  { reference: 'RS0304', shop_name: 'Datsun 510 Azzurra #8', shops: [{ shop: 'Cric Crac', name: 'Datsun 510 Azzurra #8' }] },
  { reference: 'SC9000', shop_name: 'Porsche 911 1973', shops: [{ shop: 'Evotec', name: 'Porsche 911 1973' }] },
];
const car = (n, over) => ({ n, is_car: true, brand: null, model_name: 'x', vehicle_type: null, dorsal: null, ...over });

async function read(products) {
  const fetchImpl = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ output: [{ content: [{ type: 'output_text', text: JSON.stringify({ products }) }] }] }),
  });
  const result = await readCarNames(
    rows, { brandNames: ['Revoslot'], examples: ['Revoslot | RS0001 | Porsche 911'] },
    { fetchImpl, env: { OPENAI_API_KEY: 'k' } },
  );
  return { result, body: JSON.parse(fetchImpl.mock.calls[0][1].body) };
}

describe('catalogNewsReader', () => {
  test('devuelve cada coche en su sitio aunque lleguen desordenados', async () => {
    const { result, body } = await read([
      car(1, { model_name: 'Porsche 911 1973' }),
      car(0, { brand: 'Revoslot', model_name: 'Datsun 510 Azzurra #8', vehicle_type: 'Clásico', dorsal: '8' }),
    ]);
    expect(result[0]).toEqual({
      is_car: true, brand: 'Revoslot', model_name: 'Datsun 510 Azzurra #8', vehicle_type: 'Clásico', dorsal: '8',
    });
    expect(result[1].model_name).toBe('Porsche 911 1973');
    expect(body.text.format.schema.properties.products.items.properties.brand.enum).toEqual(['Revoslot', null]);
  });

  test('no acepta números que no estén en el nombre de la tienda', async () => {
    const { result } = await read([car(0, { model_name: 'Datsun 240Z', dorsal: '46' })]);
    expect(result[0]).toMatchObject({ model_name: 'Datsun 510 Azzurra #8', dorsal: null });
    expect(result[1]).toBeNull();
  });

  test('los tipos son los del formulario', () => {
    const source = fs.readFileSync(path.join(__dirname, '../../../frontend/src/data/vehicleTypes.js'), 'utf8');
    expect([...source.matchAll(/^\s+'([^']+)',$/gm)].map((m) => m[1])).toEqual(VEHICLE_TYPES);
  });
});
