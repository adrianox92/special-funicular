jest.mock('../../lib/catalogColorVision', () => ({
  colorVisionConfigured: jest.fn(() => true),
  detectCarColor: jest.fn(),
}));

const { detectCarColor, colorVisionConfigured } = require('../../lib/catalogColorVision');
const { runDailyColorFill, startColorFill } = require('../../lib/catalogColorFill');

const ITEM = { id: 'i1', reference: 'R1', manufacturer: 'NSR', model_name: 'Mosler', image_url: 'https://otra.web/1.jpg' };

/** Cliente falso: apunta cada consulta como { table, calls } y contesta con `answer`. */
function fakeSb(answer) {
  const queries = [];
  const from = (table) => {
    const q = { table, calls: [] };
    queries.push(q);
    const builder = new Proxy({}, {
      get: (_, method) => (method === 'then'
        ? (resolve) => resolve({ error: null, data: [], ...answer(q) })
        : (...args) => { q.calls.push([method, ...args]); return builder; }),
    });
    return builder;
  };
  return { from, queries };
}

const has = (q, method) => q.calls.some(([m]) => m === method);
const pendingOnce = (updated) => (q) => {
  if (q.table === 'slot_catalog_color_pending') return { count: 1, data: has(q, 'gt') ? [] : [ITEM] };
  if (has(q, 'update')) return { data: updated };
  return { count: 1 };
};
const find = (sb, method) => sb.queries.filter((q) => has(q, method));

describe('catalogColorFill', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    colorVisionConfigured.mockReturnValue(true);
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  test('solo escribe si la ficha sigue sin color y con la misma foto, y lo apunta', async () => {
    detectCarColor.mockResolvedValue('Rojo');
    const sb = fakeSb(pendingOnce([{ id: 'i1' }]));
    const result = await (await startColorFill(sb)).finished;
    expect(result).toMatchObject({ filled: 1, errors: 0, running: false });
    const [update] = find(sb, 'update');
    expect(update.calls).toEqual(expect.arrayContaining([
      ['eq', 'image_url', ITEM.image_url], ['is', 'spec_color', null],
    ]));
    expect(find(sb, 'upsert')[0].calls[0][1]).toMatchObject({ catalog_item_id: 'i1', color: 'Rojo' });
  });

  test('si alguien puso el color mientras tanto, no lo cuenta ni lo apunta', async () => {
    detectCarColor.mockResolvedValue('Rojo');
    const sb = fakeSb(pendingOnce([]));
    expect(await (await startColorFill(sb)).finished).toMatchObject({ done: 1, filled: 0 });
    expect(find(sb, 'upsert')).toHaveLength(0);
  });

  test('sin color claro no toca la ficha, pero apunta que ya se miró', async () => {
    detectCarColor.mockResolvedValue(null);
    const sb = fakeSb(pendingOnce([]));
    expect(await (await startColorFill(sb)).finished).toMatchObject({ unclear: 1, filled: 0 });
    expect(find(sb, 'update')).toHaveLength(0);
    expect(find(sb, 'upsert')).toHaveLength(1);
  });

  test('un fallo de OpenAI sin arreglo para el análisis y deja la ficha pendiente', async () => {
    detectCarColor.mockRejectedValue(Object.assign(new Error('sin saldo'), { fatal: true }));
    const sb = fakeSb(pendingOnce([]));
    expect(await (await startColorFill(sb)).finished).toMatchObject({ errors: 1, error: 'sin saldo' });
    expect(find(sb, 'upsert')).toHaveLength(0);
  });

  test('la pasada diaria espera a que un administrador lance la primera', async () => {
    expect(await runDailyColorFill(fakeSb(() => ({ count: 0 })))).toEqual({ skipped: 'never_run' });
    colorVisionConfigured.mockReturnValue(false);
    expect(await runDailyColorFill(fakeSb(() => ({ count: 5 })))).toEqual({ skipped: 'no_key' });
    expect(detectCarColor).not.toHaveBeenCalled();
  });

  test('avisa si falta la migración', async () => {
    const sb = fakeSb(() => ({ error: { code: 'PGRST205', message: 'x' } }));
    await expect(startColorFill(sb)).rejects.toMatchObject({ status: 503, message: expect.stringMatching(/migración/) });
  });
});
