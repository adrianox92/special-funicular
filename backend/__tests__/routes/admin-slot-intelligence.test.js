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
const { getServiceClient } = require('../../lib/supabaseClients');

const ADMIN_EMAIL = 'admin@example.com';
const BRAND_ID = '11111111-1111-4111-8111-111111111111';
const CAR_ID = '22222222-2222-4222-8222-222222222222';
const RANGE = 'from=2026-12-01T00:00:00.000Z&to=2026-12-24T00:00:00.000Z';
const RANGE_PARAMS = { p_from: '2026-12-01T00:00:00.000Z', p_to: '2026-12-24T00:00:00.000Z' };

const get = (path) => request(app)
  .get(`/api/admin/slot-intelligence/${path}`)
  .set('Authorization', 'Bearer test-token');

describe('Slot Database Intelligence', () => {
  const previousAdmins = process.env.LICENSE_ADMIN_EMAILS;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.LICENSE_ADMIN_EMAILS = ADMIN_EMAIL;
    mockSupabase.auth.getUser.mockResolvedValue({
      data: { user: { id: 'admin-id', email: ADMIN_EMAIL } },
      error: null,
    });
    mockSupabase.rpc.mockReset();
  });

  afterAll(() => {
    if (previousAdmins === undefined) delete process.env.LICENSE_ADMIN_EMAILS;
    else process.env.LICENSE_ADMIN_EMAILS = previousAdmins;
  });

  test.each(['overview', 'cars', `cars/${CAR_ID}`])('403 en %s si no es administrador', async (path) => {
    mockSupabase.auth.getUser.mockResolvedValue({
      data: { user: { id: 'other', email: 'user@example.com' } },
      error: null,
    });
    const response = await get(`${path}?${RANGE}`);
    expect(response.status).toBe(403);
    expect(mockSupabase.rpc).not.toHaveBeenCalled();
  });

  test('503 si falta el cliente service-role', async () => {
    getServiceClient.mockReturnValueOnce(null);
    expect((await get(`overview?${RANGE}`)).status).toBe(503);
  });

  test('ready: false si la migración no está aplicada', async () => {
    mockSupabase.rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'no existe' } });
    const response = await get(`overview?${RANGE}`);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ ready: false });
  });

  test('500 con cualquier otro error de la base de datos', async () => {
    mockSupabase.rpc.mockResolvedValue({ data: null, error: { code: '57014', message: 'timeout' } });
    const response = await get(`overview?${RANGE}`);
    expect(response.status).toBe(500);
    expect(response.body.error).toBe('timeout');
  });

  test('devuelve el resumen del periodo', async () => {
    mockSupabase.rpc.mockResolvedValue({ data: { kpis: { vehicles: 6 }, brands: [] }, error: null });
    const response = await get(`overview?${RANGE}`);
    expect(mockSupabase.rpc).toHaveBeenCalledWith('slot_intelligence_overview', RANGE_PARAMS);
    expect(response.body).toEqual({ ready: true, kpis: { vehicles: 6 }, brands: [] });
  });

  test.each([
    ['overview', /from y to/],
    [`cars?${RANGE}&sort=precio`, /sort/],
    [`cars?${RANGE}&view=raros`, /view/],
    [`cars?${RANGE}&brand_id=nsr`, /brand_id/],
    [`cars/nada?${RANGE}`, /UUID/],
  ])('400 en %s', async (path, message) => {
    const response = await get(path);
    expect(response.status).toBe(400);
    expect(response.body.error).toMatch(message);
  });

  test('pasa los filtros y la página al listado', async () => {
    mockSupabase.rpc.mockResolvedValue({ data: { total: 51, rows: [{ reference: 'C4032' }] }, error: null });
    const response = await get(`cars?${RANGE}&search=%20porsche%20&brand_id=${BRAND_ID}&view=wanted&sort=seekers&page=3`);
    expect(mockSupabase.rpc).toHaveBeenCalledWith('slot_intelligence_car_list', {
      ...RANGE_PARAMS,
      p_search: 'porsche',
      p_brand: BRAND_ID,
      p_view: 'wanted',
      p_sort: 'seekers',
      p_limit: 25,
      p_offset: 50,
    });
    expect(response.body).toMatchObject({ ready: true, total: 51, page: 3, total_pages: 3 });
  });

  test('vuelve a la primera página si la pedida ya no existe', async () => {
    mockSupabase.rpc
      .mockResolvedValueOnce({ data: { total: 2, rows: [] }, error: null })
      .mockResolvedValueOnce({ data: { total: 2, rows: [{}, {}] }, error: null });
    const response = await get(`cars?${RANGE}&page=9`);
    expect(response.body.page).toBe(1);
    expect(response.body.rows).toHaveLength(2);
  });

  test('detalle de una ficha, y 404 si no hay datos', async () => {
    mockSupabase.rpc.mockResolvedValueOnce({ data: { car: { reference: 'C4032' }, offers: [] }, error: null });
    const found = await get(`cars/${CAR_ID}?${RANGE}`);
    expect(mockSupabase.rpc).toHaveBeenCalledWith('slot_intelligence_car_detail', { p_item: CAR_ID, ...RANGE_PARAMS });
    expect(found.body.car.reference).toBe('C4032');

    mockSupabase.rpc.mockResolvedValueOnce({ data: null, error: null });
    expect((await get(`cars/${CAR_ID}?${RANGE}`)).status).toBe(404);
  });
});
