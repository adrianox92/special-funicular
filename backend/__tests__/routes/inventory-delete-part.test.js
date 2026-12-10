jest.mock('@supabase/supabase-js', () => {
  const { mockSupabase } = require('../mocks/supabase');
  return {
    createClient: jest.fn(() => mockSupabase),
  };
});

jest.mock('../../lib/supabaseClients', () => {
  const { mockSupabase } = require('../mocks/supabase');
  return {
    getAnonClient: jest.fn(() => mockSupabase),
    getServiceClient: jest.fn(() => mockSupabase),
    getServiceOrAnonClient: jest.fn(() => mockSupabase),
    createUserScopedClient: jest.fn(() => mockSupabase),
    createServerClient: jest.fn(() => mockSupabase),
  };
});

const request = require('supertest');
const app = require('../../server');
const { mockSupabase } = require('../mocks/supabase');
const { createUserScopedClient } = require('../../lib/supabaseClients');
const { createMemorySupabase } = require('../helpers/memorySupabase');
const { buildPartIdentity } = require('../../lib/partsRegistry');

const USER = 'test-user-id';
const OTHER = 'other-user-id';
const AUTH = { Authorization: 'Bearer test-token' };

function partRow(id = 'part-1', userId = USER) {
  const ident = buildPartIdentity({
    category: 'pinion',
    name: 'Pinon 9',
    manufacturer: 'Slot',
    teeth: 9,
  });
  return {
    id,
    user_id: userId,
    identity_key: ident.identityKey,
    ...ident.fields,
  };
}

function baseTables({ extraParts = [], extraItems = [], extraComponents = [] } = {}) {
  return {
    parts: [partRow(), ...extraParts],
    inventory_items: extraItems,
    components: extraComponents,
    vehicles: [],
    technical_specs: [],
  };
}

function wireDb(db) {
  mockSupabase.from.mockImplementation((table) => db.from(table));
}

describe('DELETE /api/inventory/parts/:partId', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSupabase.auth.getUser.mockResolvedValue({
      data: { user: { id: USER } },
      error: null,
    });
  });

  test('204 y borra la pieza si no hay stock ni componentes', async () => {
    const db = createMemorySupabase(baseTables());
    wireDb(db);

    const response = await request(app)
      .delete('/api/inventory/parts/part-1')
      .set(AUTH);

    expect(response.status).toBe(204);
    expect(createUserScopedClient).toHaveBeenCalledWith('Bearer test-token');
    expect(db.snapshot('parts').find((p) => p.id === 'part-1')).toBeUndefined();
  });

  test('409 si hay líneas de stock que la referencian', async () => {
    const db = createMemorySupabase(
      baseTables({
        extraItems: [
          { id: 'inv-1', user_id: USER, part_id: 'part-1', name: 'Pinon 9' },
          { id: 'inv-2', user_id: USER, part_id: 'part-1', name: 'Pinon 9' },
        ],
      }),
    );
    wireDb(db);

    const response = await request(app)
      .delete('/api/inventory/parts/part-1')
      .set(AUTH);

    expect(response.status).toBe(409);
    expect(response.body.code).toBe('PART_IN_USE');
    expect(response.body.stock_lines).toBe(2);
    expect(response.body.mounted_components).toBe(0);
    expect(response.body.error).toMatch(/2 líneas de stock/);
    expect(db.snapshot('parts')).toHaveLength(1);
  });

  test('409 si hay componentes montados que la referencian', async () => {
    const db = createMemorySupabase(
      baseTables({
        extraComponents: [{ id: 'comp-1', part_id: 'part-1', mounted_qty: 1 }],
      }),
    );
    wireDb(db);

    const response = await request(app)
      .delete('/api/inventory/parts/part-1')
      .set(AUTH);

    expect(response.status).toBe(409);
    expect(response.body.code).toBe('PART_IN_USE');
    expect(response.body.stock_lines).toBe(0);
    expect(response.body.mounted_components).toBe(1);
    expect(response.body.error).toMatch(/1 componente montado/);
    expect(db.snapshot('parts')).toHaveLength(1);
  });

  test('409 indica stock y componentes cuando ambos existen', async () => {
    const db = createMemorySupabase(
      baseTables({
        extraItems: [{ id: 'inv-1', user_id: USER, part_id: 'part-1' }],
        extraComponents: [
          { id: 'comp-1', part_id: 'part-1' },
          { id: 'comp-2', part_id: 'part-1' },
        ],
      }),
    );
    wireDb(db);

    const response = await request(app)
      .delete('/api/inventory/parts/part-1')
      .set(AUTH);

    expect(response.status).toBe(409);
    expect(response.body.stock_lines).toBe(1);
    expect(response.body.mounted_components).toBe(2);
    expect(response.body.error).toBe(
      'No se puede eliminar la pieza: todavía la usan 1 línea de stock y 2 componentes montados.',
    );
    expect(db.snapshot('parts')).toHaveLength(1);
  });

  test('404 si la pieza no existe para el usuario', async () => {
    const db = createMemorySupabase(baseTables());
    wireDb(db);

    const response = await request(app)
      .delete('/api/inventory/parts/missing-part')
      .set(AUTH);

    expect(response.status).toBe(404);
    expect(response.body.error).toBe('Pieza no encontrada');
  });

  test('404 si la pieza pertenece a otro usuario', async () => {
    const db = createMemorySupabase({
      parts: [partRow('part-other', OTHER)],
      inventory_items: [],
      components: [],
    });
    wireDb(db);

    const response = await request(app)
      .delete('/api/inventory/parts/part-other')
      .set(AUTH);

    expect(response.status).toBe(404);
    expect(response.body.error).toBe('Pieza no encontrada');
    expect(db.snapshot('parts')).toHaveLength(1);
  });
});
