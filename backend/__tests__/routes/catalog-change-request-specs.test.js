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
const { resetAuthUserCache } = require('../../lib/resolveAuthUser');

const ADMIN_EMAIL = 'admin@example.com';
const USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ITEM_ID = '11111111-1111-4111-8111-111111111111';
const MFG_ID = '22222222-2222-4222-8222-222222222222';
const REQUEST_ID = '33333333-3333-4333-8333-333333333333';

const ITEM = {
  id: ITEM_ID,
  manufacturer_id: MFG_ID,
  model_name: 'F296 GT3',
  vehicle_type: 'GT',
  traction: 'Trasera',
  motor_position: 'inline',
  commercial_release_year: 2025,
  discontinued: false,
  upcoming_release: false,
  dorsal: '3113',
  limited_edition: false,
  limited_edition_total: null,
  real_race_results_url: null,
  real_race_photos_url: null,
  image_url: null,
  spec_motor: 'S-Can 18,000rpm',
  spec_pinion_gear: '9/27',
  spec_length_mm: 145,
  spec_front_wheels: 'Ø15.8',
  spec_rear_wheels: null,
};

function chain({ row = null, list = null } = {}) {
  const builder = {
    updatePayload: null,
    select: jest.fn(() => builder),
    eq: jest.fn(() => builder),
    in: jest.fn(() => builder),
    insert: jest.fn(() => builder),
    update: jest.fn((payload) => {
      builder.updatePayload = payload;
      return builder;
    }),
    order: jest.fn(() => builder),
    limit: jest.fn(() => builder),
    maybeSingle: jest.fn().mockResolvedValue({ data: row, error: null }),
    single: jest.fn().mockResolvedValue({ data: row, error: null }),
    then(onFulfilled, onRejected) {
      const data = list !== null ? list : row == null ? [] : [row];
      return Promise.resolve({ data, error: null }).then(onFulfilled, onRejected);
    },
  };
  return builder;
}

describe('change-requests de ficha técnica', () => {
  const previousAdmins = process.env.LICENSE_ADMIN_EMAILS;
  let items;
  let requests;
  let ratings;

  beforeEach(() => {
    jest.clearAllMocks();
    resetAuthUserCache();
    process.env.LICENSE_ADMIN_EMAILS = ADMIN_EMAIL;
    mockSupabase.auth.getUser.mockResolvedValue({
      data: { user: { id: USER_ID, email: ADMIN_EMAIL } },
      error: null,
    });
    items = chain({ row: ITEM });
    requests = chain({ row: { id: REQUEST_ID, status: 'pending' } });
    ratings = chain({ row: ITEM });
    mockSupabase.from.mockImplementation((table) => {
      if (table === 'slot_catalog_items') return items;
      if (table === 'slot_catalog_change_requests') return requests;
      if (table === 'slot_catalog_items_with_ratings') return ratings;
      return chain();
    });
  });

  afterAll(() => {
    process.env.LICENSE_ADMIN_EMAILS = previousAdmins;
  });

  test('guarda motor y piñón cambiados y conserva el resto de la ficha', async () => {
    const response = await request(app)
      .post(`/api/catalog/items/${ITEM_ID}/change-requests`)
      .set('Authorization', 'Bearer test-token')
      .field('spec_motor', 'RX-42')
      .field('spec_pinion_gear', '8/28');

    expect(response.status).toBe(201);
    const patch = requests.insert.mock.calls[0][0][0].proposed_patch;
    expect(patch.spec_motor).toBe('RX-42');
    expect(patch.spec_pinion_gear).toBe('8/28');
    expect(patch.spec_length_mm).toBe(145);
    expect(patch.spec_front_wheels).toBe('Ø15.8');
    expect(patch.model_name).toBe('F296 GT3');
  });

  test('sin specs no pisa las que ya tenía el catálogo', async () => {
    const response = await request(app)
      .post(`/api/catalog/items/${ITEM_ID}/change-requests`)
      .set('Authorization', 'Bearer test-token')
      .field('model_name', 'F296 GT3');

    expect(response.status).toBe(201);
    const patch = requests.insert.mock.calls[0][0][0].proposed_patch;
    expect(patch.spec_motor).toBe('S-Can 18,000rpm');
    expect(patch.spec_pinion_gear).toBe('9/27');
    expect(patch.spec_length_mm).toBe(145);
  });

  test('el diff de admin muestra solo las specs que cambian', async () => {
    const pending = {
      id: REQUEST_ID,
      catalog_item_id: ITEM_ID,
      status: 'pending',
      submitted_by: USER_ID,
      proposed_patch: {
        manufacturer_id: MFG_ID,
        model_name: ITEM.model_name,
        vehicle_type: ITEM.vehicle_type,
        traction: ITEM.traction,
        motor_position: ITEM.motor_position,
        commercial_release_year: ITEM.commercial_release_year,
        discontinued: false,
        upcoming_release: false,
        dorsal: ITEM.dorsal,
        limited_edition: false,
        limited_edition_total: null,
        real_race_results_url: null,
        real_race_photos_url: null,
        image_url: null,
        spec_motor: 'RX-42',
        spec_pinion_gear: '8/28',
        spec_length_mm: 145,
      },
    };
    requests = chain({ row: pending });
    mockSupabase.from.mockImplementation((table) => {
      if (table === 'slot_catalog_items') return items;
      if (table === 'slot_catalog_change_requests') return requests;
      if (table === 'slot_catalog_items_with_ratings') return ratings;
      return chain();
    });

    const response = await request(app)
      .get('/api/catalog/change-requests?status=pending')
      .set('Authorization', 'Bearer test-token');

    expect(response.status).toBe(200);
    const diffs = response.body.requests[0].field_diffs;
    const byField = Object.fromEntries(diffs.map((d) => [d.field, d]));
    expect(byField.spec_motor).toMatchObject({
      label: 'Motor',
      before: 'S-Can 18,000rpm',
      after: 'RX-42',
    });
    expect(byField.spec_pinion_gear).toMatchObject({
      label: 'Piñón / corona',
      before: '9/27',
      after: '8/28',
    });
    expect(byField.spec_length_mm).toBeUndefined();
  });

  test('aprobar persiste las specs del parche', async () => {
    const pending = {
      id: REQUEST_ID,
      catalog_item_id: ITEM_ID,
      status: 'pending',
      submitted_by: USER_ID,
      proposed_patch: {
        model_name: ITEM.model_name,
        spec_motor: 'RX-42',
        spec_pinion_gear: '8/28',
      },
    };
    requests = chain({ row: pending });
    mockSupabase.from.mockImplementation((table) => {
      if (table === 'slot_catalog_items') return items;
      if (table === 'slot_catalog_change_requests') return requests;
      return chain();
    });

    const response = await request(app)
      .post(`/api/catalog/change-requests/${REQUEST_ID}/approve`)
      .set('Authorization', 'Bearer test-token');

    expect(response.status).toBe(200);
    expect(items.updatePayload.spec_motor).toBe('RX-42');
    expect(items.updatePayload.spec_pinion_gear).toBe('8/28');
    expect(items.updatePayload).not.toHaveProperty('spec_length_mm');
  });

  test('aprobar un parche antiguo sin specs no las borra', async () => {
    const pending = {
      id: REQUEST_ID,
      catalog_item_id: ITEM_ID,
      status: 'pending',
      submitted_by: USER_ID,
      proposed_patch: {
        model_name: 'F296 GT3 corregido',
      },
    };
    requests = chain({ row: pending });
    mockSupabase.from.mockImplementation((table) => {
      if (table === 'slot_catalog_items') return items;
      if (table === 'slot_catalog_change_requests') return requests;
      return chain();
    });

    const response = await request(app)
      .post(`/api/catalog/change-requests/${REQUEST_ID}/approve`)
      .set('Authorization', 'Bearer test-token');

    expect(response.status).toBe(200);
    expect(items.updatePayload.model_name).toBe('F296 GT3 corregido');
    expect(items.updatePayload).not.toHaveProperty('spec_motor');
    expect(items.updatePayload).not.toHaveProperty('spec_pinion_gear');
    expect(items.updatePayload).not.toHaveProperty('spec_length_mm');
  });
});
