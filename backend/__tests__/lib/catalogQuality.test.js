const { findDataIssues } = require('../../lib/catalogIssueRules');
const { checkItemPhoto } = require('../../lib/catalogPhotoCheck');

const now = new Date('2027-01-02T10:00:00Z');
const item = (id, over) => ({ id, reference: id, manufacturer_id: 'm', ean: null, ...over });
const issues = (items, aliases = []) => findDataIssues({ items, aliases }, now);

describe('findDataIssues', () => {
  test('encuentra la misma referencia escrita de otra forma, solo en la misma marca', () => {
    const found = issues([
      item('1', { reference: 'SC-6021' }),
      item('2', { reference: 'SC6021' }),
      item('3', { reference: 'SC6021', manufacturer_id: 'otra' }),
    ]);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ kind: 'duplicate', catalog_item_id: '2', other_item_id: '1', issue_key: '1/2' });
  });

  test('un par repetido por referencia y por código de barras es un solo aviso', () => {
    const ean = '8430000000017';
    expect(issues([item('1', { reference: 'A-1', ean }), item('2', { reference: 'A1', ean })])).toHaveLength(1);
    expect(issues([item('1', { ean }), item('2')], [{ catalog_item_id: '2', alias_reference: 'ZZ', ean }])).toHaveLength(1);
  });

  test('un alias de la propia ficha no es un repetido', () => {
    expect(issues([item('1', { reference: 'A1' })], [{ catalog_item_id: '1', alias_reference: 'A-1', ean: null }])).toEqual([]);
  });

  test('avisa de medidas y años imposibles y deja en paz lo normal y lo vacío', () => {
    const good = { spec_length_mm: '140.5', spec_wheelbase_mm: 82, spec_height_mm: 36, spec_weight_g: 75, commercial_release_year: 2027 };
    expect(issues([item('1', good), item('2', { spec_length_mm: '', spec_wheelbase_mm: 80 })])).toEqual([]);
    const details = issues([item('1', { ...good, spec_wheelbase_mm: 145, commercial_release_year: 2072 })]).map((i) => i.detail);
    expect(details).toEqual([
      'La batalla (145 mm) no puede ser mayor o igual que la longitud (140,5 mm).',
      'El año de salida (2072) no parece correcto.',
    ]);
  });
});

describe('checkItemPhoto', () => {
  const check = (answer, over = {}) => checkItemPhoto(
    { manufacturer: 'NSR', model_name: 'Porsche 997', dorsal: '07', ...over },
    'https://x/1.jpg',
    {
      env: { OPENAI_API_KEY: 'k' },
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({ output: [{ content: [{ type: 'output_text', text: JSON.stringify(answer) }] }] }),
      }),
    },
  );

  test('sin problema no hay aviso', async () => {
    expect(await check({ problem: 'ninguno', detail: 'Se ve bien', dorsal_seen: null })).toBeNull();
  });

  test('otro coche lleva la explicación', async () => {
    expect(await check({ problem: 'otro_coche', detail: 'Se ve un BMW M4.', dorsal_seen: null })).toBe('Se ve un BMW M4.');
  });

  test('el dorsal solo cuenta si se lee otro y la ficha tiene uno', async () => {
    const other = { problem: 'otro_dorsal', detail: '', dorsal_seen: '#46' };
    expect(await check(other)).toBe('La ficha dice dorsal 07 y en la foto se lee el 46.');
    expect(await check({ ...other, dorsal_seen: '7' })).toBeNull();
    expect(await check(other, { dorsal: null })).toBeNull();
  });
});
