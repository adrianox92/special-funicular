const { suggestSpareParts, searchWords } = require('../../lib/sparePartSuggest');
const { mergeSpareParts } = require('../../lib/sparePartsSync');

const ROWS = mergeSpareParts([
  ['SC-1129B55', 'Piñón 9d Acero para eje 2mm'],
  ['SC-1129B', 'Piñón 9d Latón'],
  ['NSR6528', 'Corona angular 28 dientes'],
  ['NSR6528X', 'Motor 28000 rpm'],
  ['SP074428', 'Corona Z28 Sidewinder'],
].map(([sku, name]) => ({ hit: { sku, name }, type: null }))).map((row, index) => ({ id: `p${index}`, ...row }));

/** Imita ilike('%palabra%') sobre las filas. */
function fakeSupabase({ error = null, rows: initial = ROWS } = {}) {
  let rows = initial;
  const query = {
    select: () => query,
    ilike: (column, pattern) => {
      rows = rows.filter((row) => row[column].includes(pattern.slice(1, -1)));
      return query;
    },
    order: () => query,
    limit: async () => ({ data: error ? null : rows, error }),
  };
  return { from: jest.fn(() => query) };
}

const references = async (q) => (await suggestSpareParts(fakeSupabase(), q)).map((part) => part.reference);

describe('suggestSpareParts', () => {
  test.each(['sc1129b', 'SC-1129B', 'sc 1129b'])('«%s» pone delante la referencia exacta', async (q) => {
    await expect(references(q)).resolves.toEqual(['SC-1129B', 'SC-1129B55']);
  });

  test('tipo, dientes y marca, en cualquier orden y en inglés', async () => {
    await expect(references('coronas de 28 nsr')).resolves.toEqual(['NSR6528']);
    await expect(references('sloting plus crown 28')).resolves.toEqual(['SP074428']);
    await expect(references('pinions 9t')).resolves.toHaveLength(2);
  });

  test('el tipo de pieza y la marca escritos mandan sobre una mención en el nombre', async () => {
    const rows = mergeSpareParts([
      ['SC-9123B22', 'Chasis 3DP de Scaleauto para Soporte Motor RT4'],
      ['SC-0018', 'Slim can, Motor SC-18 25000rpm'],
    ].map(([sku, name]) => ({ hit: { sku, name }, type: null })));
    const supabase = fakeSupabase({ rows });
    const [first] = await suggestSpareParts(supabase, 'motor scaleauto');
    expect(first.reference).toBe('SC-0018');
  });

  test('no devuelve el texto interno de búsqueda', async () => {
    const [part] = await suggestSpareParts(fakeSupabase(), 'nsr corona');
    expect(part).not.toHaveProperty('search_text');
    expect(part).toMatchObject({ brand: 'NSR', category: 'crown', teeth: 28 });
  });

  test('un texto vacío o solo con signos no consulta', async () => {
    const supabase = fakeSupabase();
    await expect(suggestSpareParts(supabase, '%_,')).resolves.toEqual([]);
    await expect(suggestSpareParts(supabase, undefined)).resolves.toEqual([]);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  test('sin la migración aplicada devuelve vacío; otro error se lanza', async () => {
    await expect(suggestSpareParts(fakeSupabase({ error: { code: '42P01' } }), 'corona')).resolves.toEqual([]);
    await expect(suggestSpareParts(fakeSupabase({ error: { message: 'boom' } }), 'corona')).rejects.toThrow('boom');
  });

  test('las palabras solo llevan letras y números', () => {
    expect(searchWords('Piñones, 100% nsr_x')).toEqual(['pinon', '100', 'nsr', 'x']);
    expect(searchWords('motores ejes trencillas')).toEqual(['motor', 'ejes', 'trencilla']);
  });
});
