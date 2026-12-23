const { syncSpareParts, mergeSpareParts } = require('../../lib/sparePartsSync');
const { readSections } = require('../../lib/sparePartSources');

const NOW = new Date('2026-12-23T07:00:00Z');
const part = (sku, name, type = null) => ({ hit: { sku, name }, type });

function fakeAdmin({ lastSeen = null, lastSeenError = null, active = ['one', 'two'], upsertError = null } = {}) {
  const upserts = [];
  return {
    upserts,
    from(table) {
      if (table === 'catalog_shops') {
        return { select: () => ({ eq: async () => ({ data: active.map((adapter_key) => ({ adapter_key })), error: null }) }) };
      }
      return {
        select: () => ({
          order: () => ({
            limit: async () => ({ data: lastSeen ? [{ last_seen_at: lastSeen }] : [], error: lastSeenError }),
          }),
        }),
        upsert: async (rows, options) => {
          upserts.push({ rows, options });
          return { error: upsertError };
        },
      };
    },
  };
}

const sources = {
  one: async () => ({ products: [part('SP074734', 'Corona Z34 azul')], errors: [] }),
  two: async () => { throw new Error('HTTP 500'); },
  off: async () => ({ products: [part('X200', 'Motor')], errors: [] }),
};

describe('syncSpareParts', () => {
  test('guarda lo que da cada tienda activa aunque otra falle', async () => {
    const admin = fakeAdmin();
    const result = await syncSpareParts({ admin, now: NOW, sources });
    expect(result).toEqual({ shops: 2, saved: 1, errors: ['two: HTTP 500'] });
    expect(admin.upserts[0].options).toEqual({ onConflict: 'reference_code' });
    expect(admin.upserts[0].rows[0]).toMatchObject({ reference_code: 'SP074734', last_seen_at: NOW.toISOString() });
  });

  test('no repite antes de una semana, salvo que se fuerce', async () => {
    const lastSeen = '2026-12-20T07:00:00Z';
    const admin = fakeAdmin({ lastSeen });
    await expect(syncSpareParts({ admin, now: NOW, sources })).resolves.toMatchObject({ skipped: 'recent' });
    expect(admin.upserts).toHaveLength(0);
    await expect(syncSpareParts({ admin, now: NOW, sources, force: true })).resolves.toMatchObject({ saved: 1 });
    await expect(syncSpareParts({ admin: fakeAdmin({ lastSeen: '2026-12-16T07:00:00Z' }), now: NOW, sources }))
      .resolves.toMatchObject({ saved: 1 });
  });

  test('sin la migración aplicada no lee las tiendas', async () => {
    const read = jest.fn();
    const admin = fakeAdmin({ lastSeenError: { code: 'PGRST205', message: 'no table' } });
    await expect(syncSpareParts({ admin, now: NOW, sources: { one: read }, force: true }))
      .resolves.toMatchObject({ skipped: 'missing_table' });
    expect(read).not.toHaveBeenCalled();
  });

  test('un error al guardar sale en el resumen', async () => {
    const result = await syncSpareParts({ admin: fakeAdmin({ upsertError: { message: 'boom' } }), now: NOW, sources });
    expect(result.saved).toBe(0);
    expect(result.errors).toContain('Guardado: boom');
  });
});

test('mergeSpareParts deja una fila por pieza y completa lo que falta', () => {
  const rows = mergeSpareParts([
    part('SP074734', 'Engranaje azul', 'crown'),
    part('SLP-074734', 'Corona Sidewinder 34 dientes'),
  ]);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ name: 'Engranaje azul', teeth: 34 });
  expect(rows[0].search_text).toContain('sidewinder');
});

test('readSections sigue las páginas y no se para si una sección falla', async () => {
  const fetchPage = jest.fn(async (url) => {
    if (url.startsWith('rota')) throw new Error('HTTP 503');
    return url;
  });
  const result = await readSections({
    sections: { rota: null, motores: 'motor' },
    pageUrl: (section, page) => `${section}/${page}`,
    parse: (html) => [{ sku: html }],
    hasNext: (_html, page) => page < 2,
    fetchPage,
  });
  expect(result.products).toEqual([
    { hit: { sku: 'motores/1' }, type: 'motor' },
    { hit: { sku: 'motores/2' }, type: 'motor' },
  ]);
  expect(result.errors).toEqual(['rota: HTTP 503']);
});
