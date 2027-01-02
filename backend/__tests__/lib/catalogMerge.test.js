const { compareItems, mergeDuplicate } = require('../../lib/catalogMerge');

const fakeSb = (issue, rpc) => {
  const builder = { select: () => builder, eq: () => builder, then: (ok) => ok({ data: issue ? [issue] : [], error: null }) };
  return { from: () => builder, rpc };
};
const pair = { catalog_item_id: 'a', other_item_id: 'b' };

describe('compareItems', () => {
  test('solo salen los datos que no coinciden, con su texto', () => {
    const base = { model_name: 'Porsche 997', dorsal: '7', limited_edition: false, spec_length_mm: 140 };
    expect(compareItems(base, { ...base, dorsal: ' ', limited_edition: true, limited_edition_total: 500, spec_front_rim: 'aluminum' }))
      .toEqual([
        { field: 'dorsal', label: 'Dorsal', values: ['7', null] },
        { field: 'limited_edition', label: 'Edición limitada', values: ['No', 'Sí, 500 unidades'] },
        { field: 'spec_front_rim', label: 'Llanta delantera', values: [null, 'Aluminio'] },
      ]);
  });
});

describe('mergeDuplicate', () => {
  test('quita la otra ficha del aviso', async () => {
    const rpc = jest.fn().mockResolvedValue({ data: { vehicles: 2, unused_image_url: null }, error: null });
    expect(await mergeDuplicate(fakeSb(pair, rpc), 'i', { keep: 'b', take: ['image_url'], userId: 'u' })).toEqual({ vehicles: 2 });
    expect(rpc).toHaveBeenCalledWith('merge_slot_catalog_items', { p_keep: 'b', p_drop: 'a', p_take: ['image_url'], p_user: 'u' });
  });

  test('no une fichas de fuera del aviso, datos desconocidos ni avisos que ya no existen', async () => {
    const rpc = jest.fn();
    await expect(mergeDuplicate(fakeSb(pair, rpc), 'i', { keep: 'z' })).rejects.toMatchObject({ status: 400 });
    await expect(mergeDuplicate(fakeSb(pair, rpc), 'i', { keep: 'a', take: ['id'] })).rejects.toMatchObject({ status: 400 });
    await expect(mergeDuplicate(fakeSb(null, rpc), 'i', { keep: 'a' })).rejects.toMatchObject({ status: 404 });
    expect(rpc).not.toHaveBeenCalled();
  });

  test('sin la migración dice cuál falta', async () => {
    const rpc = jest.fn().mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'x' } });
    await expect(mergeDuplicate(fakeSb(pair, rpc), 'i', { keep: 'a' })).rejects.toMatchObject({
      status: 503, message: expect.stringContaining('20270102220000'),
    });
  });
});
