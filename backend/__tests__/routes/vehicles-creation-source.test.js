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
const { createVehicleMultipartFields, applyMultipart } = require('../helpers/createVehicleMultipart');

const USER_ID = 'test-user-id';
const AUTH = { Authorization: 'Bearer test-token' };
const ITEM_ID = 'f837090b-c5a9-4749-a828-3d67a04f6b60';
const VEHICLE_ID = '22222222-2222-4222-8222-222222222222';

function chainable(overrides = {}) {
  const builder = {
    select: jest.fn(() => builder),
    eq: jest.fn(() => builder),
    limit: jest.fn(async () => ({ data: [], error: null })),
    maybeSingle: jest.fn(async () => ({ data: null, error: null })),
    single: jest.fn(async () => ({ data: { id: VEHICLE_ID }, error: null })),
    insert: jest.fn(() => builder),
    update: jest.fn(() => builder),
    ...overrides,
  };
  return builder;
}

function mockPostLookups() {
  const inserts = [];
  mockSupabase.from.mockImplementation((table) => {
    if (table === 'slot_catalog_items') {
      return chainable({
        maybeSingle: jest.fn(async () => ({ data: { id: ITEM_ID }, error: null })),
      });
    }
    if (table === 'vehicles') {
      return chainable({
        insert: jest.fn((payload) => {
          inserts.push(payload);
          return chainable({
            single: jest.fn(async () => ({
              data: {
                id: VEHICLE_ID,
                creation_source: payload[0]?.creation_source ?? null,
              },
              error: null,
            })),
          });
        }),
      });
    }
    if (table === 'vehicle_save_errors') {
      return { insert: jest.fn(() => Promise.resolve({ data: null, error: null })) };
    }
    throw new Error(`from(${table}) inesperado`);
  });
  mockSupabase.rpc = jest.fn().mockResolvedValue({ data: null, error: null });
  return { inserts };
}

describe('POST /api/vehicles — creation_source', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSupabase.auth.getUser.mockResolvedValue({
      data: { user: { id: USER_ID } },
      error: null,
    });
  });

  test('omite el campo y persiste manual (compatibilidad hacia atrás)', async () => {
    const { inserts } = mockPostLookups();
    const req = request(app).post('/api/vehicles').set(AUTH);
    const response = await applyMultipart(
      req,
      createVehicleMultipartFields({ model: 'Libre', manufacturer: 'Ninco', type: 'GT' }),
    );

    expect(response.status).toBe(201);
    expect(inserts[0][0].creation_source).toBe('manual');
  });

  test.each(['catalog', 'barcode_scan', 'api'])('persiste creation_source=%s', async (source) => {
    const { inserts } = mockPostLookups();
    const req = request(app).post('/api/vehicles').set(AUTH);
    const response = await applyMultipart(
      req,
      createVehicleMultipartFields(
        { model: '911', manufacturer: 'NSR', type: 'GT' },
        { creationSource: source },
      ),
    );

    expect(response.status).toBe(201);
    expect(inserts[0][0].creation_source).toBe(source);
  });

  test('rechaza un valor inválido y no inserta', async () => {
    const { inserts } = mockPostLookups();
    const response = await request(app)
      .post('/api/vehicles')
      .set(AUTH)
      .field('model', 'Libre')
      .field('manufacturer', 'Ninco')
      .field('type', 'GT')
      .field('creation_source', 'mcp');

    expect(response.status).toBe(400);
    expect(response.body.error).toBe('creation_source no válido');
    expect(inserts).toEqual([]);
  });

  test('POST no acepta import (solo el endpoint de importación)', async () => {
    const { inserts } = mockPostLookups();
    const response = await request(app)
      .post('/api/vehicles')
      .set(AUTH)
      .field('model', 'Libre')
      .field('manufacturer', 'Ninco')
      .field('type', 'GT')
      .field('creation_source', 'import');

    expect(response.status).toBe(400);
    expect(response.body.error).toBe('creation_source no válido');
    expect(inserts).toEqual([]);
  });
});

describe('PUT /api/vehicles/:id — creation_source inmutable', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSupabase.auth.getUser.mockResolvedValue({
      data: { user: { id: USER_ID } },
      error: null,
    });
  });

  test('el payload de update no incluye ni pisa creation_source', async () => {
    const updates = [];
    mockSupabase.from.mockImplementation((table) => {
      if (table === 'vehicles') {
        return chainable({
          single: jest.fn(async () => ({
            data: {
              id: VEHICLE_ID,
              modified: false,
              reference: null,
              manufacturer: 'Ninco',
              catalog_item_id: null,
              creation_source: 'catalog',
            },
            error: null,
          })),
          update: jest.fn((payload) => {
            updates.push(payload);
            return chainable({
              single: jest.fn(async () => ({
                data: { id: VEHICLE_ID, model: payload.model, creation_source: 'catalog' },
                error: null,
              })),
            });
          }),
        });
      }
      if (table === 'vehicle_save_errors') {
        return { insert: jest.fn(() => Promise.resolve({ data: null, error: null })) };
      }
      throw new Error(`from(${table}) inesperado en PUT`);
    });
    mockSupabase.rpc = jest.fn().mockResolvedValue({ data: null, error: null });

    const response = await request(app)
      .put(`/api/vehicles/${VEHICLE_ID}`)
      .set(AUTH)
      .field('model', 'Libre editado')
      .field('manufacturer', 'Ninco')
      .field('type', 'GT')
      .field('creation_source', 'manual');

    expect(response.status).toBe(200);
    expect(updates).toHaveLength(1);
    expect(updates[0]).not.toHaveProperty('creation_source');
  });
});

describe('POST /api/vehicles/import — creation_source=import', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSupabase.auth.getUser.mockResolvedValue({
      data: { user: { id: USER_ID } },
      error: null,
    });
  });

  test('cada alta desde CSV persiste creation_source import', async () => {
    const inserts = [];
    mockSupabase.from.mockImplementation((table) => {
      if (table === 'vehicles') {
        return chainable({
          limit: jest.fn(async () => ({ data: [], error: null })),
          insert: jest.fn((payload) => {
            inserts.push(payload);
            return chainable({
              single: jest.fn(async () => ({
                data: { id: VEHICLE_ID, creation_source: payload[0]?.creation_source },
                error: null,
              })),
            });
          }),
        });
      }
      if (table === 'slot_catalog_items_with_ratings') {
        return chainable();
      }
      throw new Error(`from(${table}) inesperado en import`);
    });

    const csv = 'Marca,Modelo,Tipo\nNSR,911,GT\n';
    const mapping = JSON.stringify({
      manufacturer: 'Marca',
      model: 'Modelo',
      type: 'Tipo',
    });

    const response = await request(app)
      .post('/api/vehicles/import')
      .set(AUTH)
      .field('mapping', mapping)
      .field('duplicateMode', 'skip')
      .attach('file', Buffer.from(csv, 'utf8'), 'garage.csv');

    expect(response.status).toBe(200);
    expect(response.body.inserted).toBe(1);
    expect(inserts[0][0].creation_source).toBe('import');
    expect(inserts[0][0].model).toBe('911');
  });
});
