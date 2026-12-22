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

const request = require('supertest');
const app = require('../../server');
const { mockSupabase } = require('../mocks/supabase');

const ADMIN_EMAIL = 'admin@example.com';
const RANGE = 'from=2026-12-01T00:00:00.000Z&to=2026-12-08T00:00:00.000Z';
const get = (query) => request(app).get(`/api/admin/platform-overview?${query}`).set('Authorization', 'Bearer t');
const loginAs = (email) =>
  mockSupabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'id', email } }, error: null });

describe('GET /api/admin/platform-overview', () => {
  const previousAdmins = process.env.LICENSE_ADMIN_EMAILS;

  beforeEach(() => {
    process.env.LICENSE_ADMIN_EMAILS = ADMIN_EMAIL;
    loginAs(ADMIN_EMAIL);
    mockSupabase.rpc = jest.fn().mockResolvedValue({ data: { bucket: 'day', series: [] }, error: null });
  });

  afterAll(() => {
    if (previousAdmins === undefined) delete process.env.LICENSE_ADMIN_EMAILS;
    else process.env.LICENSE_ADMIN_EMAILS = previousAdmins;
  });

  test('403 si no es administrador', async () => {
    loginAs('otra@example.com');
    expect((await get(RANGE)).status).toBe(403);
    expect(mockSupabase.rpc).not.toHaveBeenCalled();
  });

  test('400 si el rango no es válido', async () => {
    expect((await get('from=2026-12-01')).status).toBe(400);
    expect((await get('from=2024-01-01&to=2026-01-01')).status).toBe(400);
  });

  test('devuelve el resumen con el objetivo de retención', async () => {
    const { status, body } = await get(RANGE);
    expect(status).toBe(200);
    expect(body).toMatchObject({ ready: true, bucket: 'day', goal: { target_min_pct: 8 } });
    expect(mockSupabase.rpc).toHaveBeenCalledWith('admin_platform_overview', {
      p_from: '2026-12-01T00:00:00.000Z',
      p_to: '2026-12-08T00:00:00.000Z',
    });
  });

  test('ready: false si falta la migración; 500 en cualquier otro error', async () => {
    mockSupabase.rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'no existe' } });
    expect((await get(RANGE)).body).toEqual({ ready: false });
    mockSupabase.rpc.mockResolvedValue({ data: null, error: { code: '42P01', message: 'falta tabla' } });
    expect((await get(RANGE)).status).toBe(500);
  });
});
