const { createCatalogDb } = require('../mocks/catalogDb');
const {
  CHECK_MS,
  getCatalogSearchIndex,
  markCatalogSearchStale,
  resetCatalogSearchStore,
} = require('../../lib/catalogSearchStore');

const T0 = Date.parse('2027-01-01T10:00:00Z');
const OLD = '2026-01-01T00:00:00Z';
const item = (id, extra = {}) => ({
  id, reference: id, manufacturer_id: 'm', model_name: `Coche ${id}`, updated_at: OLD, ...extra,
});

/** Como supabase-js: el fallo llega en la respuesta, no como excepción. */
const brokenDb = () => {
  const builder = new Proxy({}, {
    get: (_, key) => (key === 'then'
      ? (ok) => Promise.resolve({ data: null, error: { message: 'caída' } }).then(ok)
      : () => builder),
  });
  return builder;
};

let db;
beforeEach(() => {
  resetCatalogSearchStore();
  db = createCatalogDb({
    items: Array.from({ length: 1500 }, (_, i) => item(`r${i}`)),
    brands: [{ id: 'm', name: 'Ninco' }],
  });
});

const itemRowsRead = () =>
  db.calls.filter((c) => c.table === 'slot_catalog_items').reduce((n, c) => n + c.rows, 0);

describe('catalogSearchStore', () => {
  test('lee todas las páginas una sola vez aunque lleguen búsquedas a la vez', async () => {
    const [a, b] = await Promise.all([getCatalogSearchIndex(db, T0), getCatalogSearchIndex(db, T0)]);
    expect(a).toBe(b);
    expect(a.docs).toHaveLength(1500);
    expect(itemRowsRead()).toBe(1500);
    await getCatalogSearchIndex(db, T0 + 1000);
    expect(itemRowsRead()).toBe(1500);
  });

  test('pasado un minuto solo pide lo que ha cambiado', async () => {
    const first = await getCatalogSearchIndex(db, T0);
    const later = T0 + CHECK_MS + 1;
    expect(await getCatalogSearchIndex(db, later)).toBe(first);
    expect(itemRowsRead()).toBe(1500);

    db.tables.slot_catalog_items.push(item('nuevo', { updated_at: new Date(later).toISOString() }));
    const next = await getCatalogSearchIndex(db, later + CHECK_MS + 1);
    expect(next.docs).toHaveLength(1501);
    expect(itemRowsRead()).toBe(1501);
  });

  test('una ficha borrada desaparece tras una escritura', async () => {
    await getCatalogSearchIndex(db, T0);
    db.tables.slot_catalog_items.pop();
    markCatalogSearchStale();
    expect((await getCatalogSearchIndex(db, T0 + 1000)).docs).toHaveLength(1499);
  });

  test('si falla el refresco sigue con el índice anterior', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const first = await getCatalogSearchIndex(db, T0);
    expect(await getCatalogSearchIndex(brokenDb(), T0 + CHECK_MS + 1)).toBe(first);
    warn.mockRestore();
  });

  test('sin índice, el error llega a quien busca y el siguiente intento funciona', async () => {
    await expect(getCatalogSearchIndex(brokenDb(), T0)).rejects.toThrow('caída');
    expect((await getCatalogSearchIndex(db, T0)).docs).toHaveLength(1500);
  });
});
