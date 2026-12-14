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
const { getServiceClient } = require('../../lib/supabaseClients');
const { coverageFieldKeys, coverageKeyFieldKeys } = require('../../lib/catalogSpecCoverageFields');

const ADMIN_EMAIL = 'admin@example.com';

function emptyBuilder(rows = []) {
  const builder = {
    select: jest.fn(() => builder),
    order: jest.fn(() => builder),
    is: jest.fn(() => builder),
    eq: jest.fn(() => builder),
    in: jest.fn(() => builder),
    gte: jest.fn(() => builder),
    lte: jest.fn(() => builder),
    not: jest.fn(() => builder),
    range: jest.fn(() => Promise.resolve({ data: rows, error: null })),
  };
  return builder;
}

describe('cobertura de especificaciones', () => {
  const previousAdmins = process.env.LICENSE_ADMIN_EMAILS;
  const previousCron = process.env.CRON_SECRET;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.LICENSE_ADMIN_EMAILS = ADMIN_EMAIL;
    process.env.CRON_SECRET = 'cron-test-secret';
    mockSupabase.auth.getUser.mockResolvedValue({
      data: { user: { id: 'admin-id', email: ADMIN_EMAIL } },
      error: null,
    });
    mockSupabase.from.mockImplementation(() => emptyBuilder([]));
    mockSupabase.rpc.mockResolvedValue({ data: 1012, error: null });
  });

  afterAll(() => {
    if (previousAdmins === undefined) delete process.env.LICENSE_ADMIN_EMAILS;
    else process.env.LICENSE_ADMIN_EMAILS = previousAdmins;
    if (previousCron === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previousCron;
  });

  test('GET summary responde 403 si no es admin', async () => {
    mockSupabase.auth.getUser.mockResolvedValue({
      data: { user: { id: 'other', email: 'user@example.com' } },
      error: null,
    });
    const response = await request(app)
      .get('/api/admin/catalog-spec-coverage/summary')
      .set('Authorization', 'Bearer test-token');
    expect(response.status).toBe(403);
  });

  test('GET summary responde 400 si el periodo no es 7, 30 o 90', async () => {
    const response = await request(app)
      .get('/api/admin/catalog-spec-coverage/summary?period=14')
      .set('Authorization', 'Bearer test-token');
    expect(response.status).toBe(400);
  });

  test('GET summary responde 503 sin service role', async () => {
    getServiceClient.mockReturnValueOnce(null);
    const response = await request(app)
      .get('/api/admin/catalog-spec-coverage/summary')
      .set('Authorization', 'Bearer test-token');
    expect(response.status).toBe(503);
  });

  test('GET summary vacío cuando no hay snapshots', async () => {
    const response = await request(app)
      .get('/api/admin/catalog-spec-coverage/summary?period=30')
      .set('Authorization', 'Bearer test-token');
    expect(response.status).toBe(200);
    expect(response.body.asOf).toBeNull();
    expect(response.body.baseline.status).toBe('empty');
    expect(response.body.global).toBeNull();
  });

  test('el cron sin secreto responde 401', async () => {
    const response = await request(app).post('/api/cron/catalog-spec-snapshot');
    expect(response.status).toBe(401);
  });

  test('dos capturas el mismo día devuelven el recuento del RPC sin sumarlo', async () => {
    const first = await request(app)
      .post('/api/cron/catalog-spec-snapshot')
      .set('Authorization', 'Bearer cron-test-secret');
    const second = await request(app)
      .post('/api/cron/catalog-spec-snapshot')
      .set('Authorization', 'Bearer cron-test-secret');
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(first.body.rows).toBe(1012);
    expect(second.body.rows).toBe(1012);
    expect(mockSupabase.rpc).toHaveBeenCalledTimes(2);
    expect(mockSupabase.rpc).toHaveBeenCalledWith('catalog_spec_coverage_capture', {
      p_fields: coverageFieldKeys(),
      p_key_fields: coverageKeyFieldKeys(),
    });
  });

  test('POST snapshot de admin responde 403 si no es admin', async () => {
    mockSupabase.auth.getUser.mockResolvedValue({
      data: { user: { id: 'other', email: 'user@example.com' } },
      error: null,
    });
    const response = await request(app)
      .post('/api/admin/catalog-spec-coverage/snapshot')
      .set('Authorization', 'Bearer test-token');
    expect(response.status).toBe(403);
  });
});
