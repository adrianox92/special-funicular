jest.mock('@supabase/supabase-js', () => {
  const { mockSupabase } = require('../mocks/supabase');
  return { createClient: jest.fn(() => mockSupabase) };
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

jest.mock('../../lib/catalogImageStorage', () => ({
  CATALOG_IMAGES_BUCKET: 'catalog-images',
  uploadCatalogImageBuffer: jest.fn(),
  uploadBrandLogoBuffer: jest.fn(),
  catalogStoragePathFromPublicUrl: jest.fn(),
  removeCatalogObjectByPublicUrl: jest.fn().mockResolvedValue({ error: null }),
}));

const request = require('supertest');
const app = require('../../server');
const { mockSupabase } = require('../mocks/supabase');
const { resetAuthUserCache } = require('../../lib/resolveAuthUser');

const ADMIN_EMAIL = 'admin@example.com';
const ITEM_ID = '11111111-1111-4111-8111-111111111111';
const ITEM_ID_2 = '22222222-2222-4222-8222-222222222222';
const SESSION_ID = '44444444-4444-4444-8444-444444444444';
const EAN = '4006381333931';
const NORMALIZED = '04006381333931';

function thenable(result) {
  const builder = {
    select: jest.fn(() => builder),
    eq: jest.fn(() => builder),
    in: jest.fn(() => builder),
    order: jest.fn(() => builder),
    limit: jest.fn(() => builder),
    update: jest.fn((payload) => {
      builder.updatePayload = payload;
      return builder;
    }),
    maybeSingle: jest.fn().mockResolvedValue(result),
    then(onFulfilled, onRejected) {
      return Promise.resolve(result).then(onFulfilled, onRejected);
    },
  };
  return builder;
}

function authHeader() {
  return { Authorization: 'Bearer test-token' };
}

describe('lookup-ean y cola de códigos', () => {
  const previousAdmins = process.env.LICENSE_ADMIN_EMAILS;
  const calls = [];

  beforeEach(() => {
    jest.clearAllMocks();
    resetAuthUserCache();
    calls.length = 0;
    process.env.LICENSE_ADMIN_EMAILS = ADMIN_EMAIL;
    mockSupabase.auth.getUser.mockResolvedValue({
      data: { user: { id: 'admin-id', email: ADMIN_EMAIL } },
      error: null,
    });
    mockSupabase.rpc.mockResolvedValue({ data: null, error: null });
    mockSupabase.from.mockImplementation((table) => {
      const builder = thenable({ data: [], error: null });
      calls.push({ table, builder });
      return builder;
    });
  });

  afterAll(() => {
    if (previousAdmins === undefined) delete process.env.LICENSE_ADMIN_EMAILS;
    else process.env.LICENSE_ADMIN_EMAILS = previousAdmins;
  });

  function lookup(code) {
    return request(app)
      .get('/api/catalog/lookup-ean')
      .set(authHeader())
      .query({
        code,
        source: 'typed',
        surface: 'desktop',
        scan_session_id: SESSION_ID,
      });
  }

  test('un código que no es GTIN no se registra', async () => {
    const response = await lookup('https://tienda.example/p/1');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'invalid', items: [] });
    expect(mockSupabase.rpc).not.toHaveBeenCalled();
    expect(mockSupabase.from).not.toHaveBeenCalled();
  });

  test('una sola ficha', async () => {
    const item = { id: ITEM_ID, reference: 'C1', ean: EAN, model_name: 'Puma', manufacturer: 'Ninco' };
    mockSupabase.from.mockImplementation((table) => {
      if (table === 'slot_catalog_items_with_ratings') return thenable({ data: [item], error: null });
      return thenable({ data: [], error: null });
    });
    const response = await lookup(EAN);
    expect(response.status).toBe(200);
    expect(response.body.status).toBe('single');
    expect(response.body.items).toEqual([item]);
    expect(mockSupabase.rpc).not.toHaveBeenCalled();
  });

  test('varias fichas con el mismo EAN', async () => {
    const items = [
      { id: ITEM_ID, reference: 'A', ean: EAN, model_name: 'Uno', manufacturer: 'Carrera' },
      { id: ITEM_ID_2, reference: 'B', ean: EAN, model_name: 'Dos', manufacturer: 'Carrera' },
    ];
    mockSupabase.from.mockImplementation((table) => {
      if (table === 'slot_catalog_items_with_ratings') return thenable({ data: items, error: null });
      return thenable({ data: [], error: null });
    });
    const response = await lookup(EAN);
    expect(response.status).toBe(200);
    expect(response.body.status).toBe('multiple');
    expect(response.body.items).toHaveLength(2);
  });

  test('sin ficha registra el miss', async () => {
    const response = await lookup(EAN);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'none', items: [] });
    expect(mockSupabase.rpc).toHaveBeenCalledWith('record_barcode_scan_miss', expect.objectContaining({
      p_normalized_ean: NORMALIZED,
      p_format: 'EAN_13',
      p_raw_code: EAN,
      p_user_id: 'admin-id',
      p_source: 'typed',
      p_surface: 'desktop',
      p_scan_session_id: SESSION_ID,
    }));
  });

  test('si el registro falla, la respuesta sigue siendo none', async () => {
    mockSupabase.rpc.mockRejectedValue(new Error('db down'));
    const response = await lookup(EAN);
    expect(response.status).toBe(200);
    expect(response.body.status).toBe('none');
  });

  test('asignar escribe el EAN solo si la ficha lo tiene vacío', async () => {
    const builders = [];
    mockSupabase.from.mockImplementation((table) => {
      const nth = builders.filter((row) => row.table === table).length;
      let result = { data: null, error: null };
      if (table === 'barcode_scan_misses' && nth === 0) {
        result = { data: { normalized_ean: NORMALIZED, status: 'pending', format: 'EAN_13' }, error: null };
      }
      if (table === 'slot_catalog_items' && nth === 0) {
        result = { data: { id: ITEM_ID, ean: null }, error: null };
      }
      const builder = thenable(result);
      builders.push({ table, builder });
      return builder;
    });

    const response = await request(app)
      .post(`/api/catalog/admin/barcode-misses/${NORMALIZED}/link`)
      .set(authHeader())
      .send({ catalog_item_id: ITEM_ID });

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('linked_existing');
    const itemUpdate = builders.find((row) => row.table === 'slot_catalog_items' && row.builder.updatePayload);
    expect(itemUpdate.builder.updatePayload).toEqual({ ean: EAN });
    const missUpdate = builders.find((row) => row.table === 'barcode_scan_misses' && row.builder.updatePayload);
    expect(missUpdate.builder.updatePayload.status).toBe('linked_existing');
  });

  test('asignar responde 409 si la ficha ya tiene otro EAN', async () => {
    mockSupabase.from.mockImplementation((table) => {
      if (table === 'barcode_scan_misses') {
        return thenable({ data: { normalized_ean: NORMALIZED, status: 'pending' }, error: null });
      }
      if (table === 'slot_catalog_items') {
        return thenable({ data: { id: ITEM_ID, ean: '96385074' }, error: null });
      }
      return thenable({ data: null, error: null });
    });

    const response = await request(app)
      .post(`/api/catalog/admin/barcode-misses/${NORMALIZED}/link`)
      .set(authHeader())
      .send({ catalog_item_id: ITEM_ID });

    expect(response.status).toBe(409);
    expect(response.body.error).toMatch(/otro EAN/);
  });

  test('un código ignored no vuelve a pending al intentar asignarlo', async () => {
    const builders = [];
    mockSupabase.from.mockImplementation((table) => {
      const builder = thenable({
        data: table === 'barcode_scan_misses'
          ? { normalized_ean: NORMALIZED, status: 'ignored' }
          : null,
        error: null,
      });
      builders.push({ table, builder });
      return builder;
    });

    const response = await request(app)
      .post(`/api/catalog/admin/barcode-misses/${NORMALIZED}/link`)
      .set(authHeader())
      .send({ catalog_item_id: ITEM_ID });

    expect(response.status).toBe(409);
    expect(builders.some((row) => row.builder.updatePayload)).toBe(false);
  });

  test('ignorar marca el código y guarda la nota', async () => {
    const builders = [];
    mockSupabase.from.mockImplementation((table) => {
      const nth = builders.filter((row) => row.table === table).length;
      const result = table === 'barcode_scan_misses' && nth === 0
        ? { data: { normalized_ean: NORMALIZED, status: 'pending' }, error: null }
        : { data: null, error: null };
      const builder = thenable(result);
      builders.push({ table, builder });
      return builder;
    });

    const response = await request(app)
      .post(`/api/catalog/admin/barcode-misses/${NORMALIZED}/ignore`)
      .set(authHeader())
      .send({ note: 'Código de una tienda' });

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('ignored');
    const missUpdate = builders.find((row) => row.builder.updatePayload);
    expect(missUpdate.builder.updatePayload).toMatchObject({
      status: 'ignored',
      resolution_note: 'Código de una tienda',
    });
  });
});
