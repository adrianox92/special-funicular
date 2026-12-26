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

const ROW = {
  id: 't-1',
  vehicle_id: 'v-1',
  best_lap_time: '00:11.674',
  best_lap_timestamp: 11.674,
  lane: '1',
  circuit_id: null,
  circuit: null,
  timing_date: '2026-12-26',
  laps: 14,
  average_time: '00:12.732',
  average_time_timestamp: 12.732,
  session_type: 'TRAINING',
};

/** Como PostgREST: solo devuelve las columnas pedidas en el select. */
function createQueryBuilder(rows) {
  let columns = [];
  const pick = () =>
    rows.map((row) => Object.fromEntries(columns.filter((c) => c in row).map((c) => [c, row[c]])));
  const builder = {
    select: jest.fn((cols) => {
      columns = String(cols).split(',').map((c) => c.trim());
      return builder;
    }),
    then: (ok, fail) => Promise.resolve({ data: pick(), error: null }).then(ok, fail),
    single: jest.fn(async () => ({ data: pick()[0] ?? null, error: null })),
    maybeSingle: jest.fn(async () => ({ data: pick()[0] ?? null, error: null })),
  };
  for (const method of ['eq', 'order', 'limit', 'update']) {
    builder[method] = jest.fn(() => builder);
  }
  return builder;
}

describe('GET /api/sync/timings', () => {
  test('incluye la media de vuelta y el tipo de sesión (tendencia semanal de Slot Lap Timer)', async () => {
    const tables = {
      user_api_keys: [{ user_id: 'u-1' }],
      vehicles: [{ id: 'v-1' }],
      vehicle_timings: [ROW],
    };
    mockSupabase.from.mockImplementation((table) => createQueryBuilder(tables[table] ?? []));

    const res = await request(app)
      .get('/api/sync/timings?vehicle_id=v-1&lane=1')
      .set('X-API-Key', 'sc_test_fixture_not_a_secret');

    expect(res.status).toBe(200);
    expect(res.body.timings).toEqual([ROW]);
  });
});
