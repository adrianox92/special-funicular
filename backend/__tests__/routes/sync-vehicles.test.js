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

const USER_ID = '88888888-8888-4888-8888-888888888888';
const OWN_PHOTO = 'https://abcd.supabase.co/storage/v1/object/public/vehicle-images/own.webp';
const CATALOG_PHOTO = 'https://abcd.supabase.co/storage/v1/object/public/catalog-images/catalog/911.webp';

function createQueryBuilder(resolveValue = { data: null, error: null }) {
  const builder = {
    then(onFulfilled, onRejected) {
      return Promise.resolve(resolveValue).then(onFulfilled, onRejected);
    },
    maybeSingle: jest.fn().mockResolvedValue(resolveValue),
    single: jest.fn().mockResolvedValue(resolveValue),
  };
  for (const method of ['select', 'eq', 'in', 'is', 'order', 'range', 'update']) {
    builder[method] = jest.fn().mockReturnThis();
  }
  return builder;
}

function vehicle(id, catalogItemId) {
  return {
    id,
    model: `Coche ${id}`,
    manufacturer: 'NSR',
    type: 'GT',
    traction: 'RWD',
    catalog_item_id: catalogItemId,
  };
}

function mockTables(overrides = {}) {
  const vehicles = [vehicle('propia', 'cat-1'), vehicle('catalogo', 'cat-1'), vehicle('sin-foto', null)];
  const tables = {
    user_api_keys: { data: { user_id: USER_ID }, error: null },
    vehicles: { data: vehicles, count: vehicles.length, error: null },
    vehicle_images: {
      data: [{ vehicle_id: 'propia', image_url: OWN_PHOTO, view_type: 'left' }],
      error: null,
    },
    slot_catalog_items: { data: [{ id: 'cat-1', image_url: CATALOG_PHOTO }], error: null },
    ...overrides,
  };
  mockSupabase.from.mockImplementation((table) => createQueryBuilder(tables[table]));
}

function getVehicles() {
  return request(app).get('/api/sync/vehicles').set('X-API-Key', 'sc_test_fixture_not_a_secret');
}

describe('GET /api/sync/vehicles: imagen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('foto propia primero, luego la del catálogo enlazado, y null si no hay ninguna', async () => {
    mockTables();
    const res = await getVehicles();

    expect(res.status).toBe(200);
    expect(res.body.vehicles.map((v) => [v.id, v.image])).toEqual([
      ['propia', OWN_PHOTO],
      ['catalogo', CATALOG_PHOTO],
      ['sin-foto', null],
    ]);
  });

  test('no añade catalog_item_id al contrato', async () => {
    mockTables();
    const res = await getVehicles();

    expect(Object.keys(res.body.vehicles[0]).sort()).toEqual(
      ['id', 'image', 'manufacturer', 'model', 'traction', 'type'],
    );
  });

  test('si falla la consulta del catálogo, el listado sigue respondiendo', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockTables({ slot_catalog_items: { data: null, error: { message: 'boom' } } });
    const res = await getVehicles();
    errorSpy.mockRestore();

    expect(res.status).toBe(200);
    expect(res.body.vehicles.map((v) => v.image)).toEqual([OWN_PHOTO, null, null]);
  });
});
