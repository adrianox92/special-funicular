jest.mock('@supabase/supabase-js', () => {
  const { mockSupabase } = require('../mocks/supabase');
  return { createClient: jest.fn(() => mockSupabase) };
});

jest.mock('../../lib/supabaseClients', () => {
  const { mockSupabase } = require('../mocks/supabase');
  const client = () => mockSupabase;
  return {
    getAnonClient: jest.fn(client),
    getServiceClient: jest.fn(client),
    getServiceOrAnonClient: jest.fn(client),
    createUserScopedClient: jest.fn(client),
    createServerClient: jest.fn(client),
  };
});

const request = require('supertest');
const app = require('../../server');
const { mockSupabase } = require('../mocks/supabase');

const ORGANIZER = 'organizer-user-id';
const COMPETITION = '11111111-1111-4111-8111-111111111111';

function query(result, updates, table) {
  const builder = {};
  ['select', 'eq', 'in', 'order', 'limit'].forEach((m) => {
    builder[m] = jest.fn(() => builder);
  });
  builder.update = jest.fn((values) => {
    updates.push([table, values]);
    return builder;
  });
  builder.single = jest.fn().mockResolvedValue(result);
  builder.maybeSingle = jest.fn().mockResolvedValue(result);
  builder.then = (ok, ko) => Promise.resolve(result).then(ok, ko);
  return builder;
}

function setup({ status = 'published', organizer = ORGANIZER } = {}) {
  const updates = [];
  mockSupabase.auth.getUser.mockResolvedValue({
    data: { user: { id: ORGANIZER, email: 'org@test.com' } },
    error: null,
  });
  mockSupabase.from.mockImplementation((table) => {
    if (table === 'competitions') {
      return query({ data: { id: COMPETITION, organizer, status, club_id: null }, error: null }, updates, table);
    }
    if (table === 'competition_participants') {
      return query({ data: [{ id: 'a' }, { id: 'b' }], error: null }, updates, table);
    }
    return query({ data: null, error: null }, updates, table);
  });
  return updates;
}

const put = (body) =>
  request(app).put(`/api/competitions/${COMPETITION}/start-grid`).set('Authorization', 'Bearer token').send(body);

const BODY = {
  settings: { order_mode: 'qualifying', qualifying_order: 'slowest' },
  participants: [{ id: 'b', qualifying_time_ms: 9000 }, { id: 'a', qualifying_time_ms: 8000 }],
};

describe('PUT /api/competitions/:id/start-grid', () => {
  test('guarda los ajustes y numera a los pilotos', async () => {
    const updates = setup();
    const res = await put(BODY);
    expect(res.status).toBe(200);
    expect(updates).toEqual([
      ['competitions', { start_grid: expect.objectContaining({ order_mode: 'qualifying', qualifying_order: 'slowest' }) }],
      ['competition_participants', { start_order: 1, qualifying_time_ms: 9000, start_lane: null }],
      ['competition_participants', { start_order: 2, qualifying_time_ms: 8000, start_lane: null }],
    ]);
  });

  test('con la carrera empezada no cambia nada', async () => {
    const updates = setup({ status: 'running' });
    const res = await put(BODY);
    expect(res.status).toBe(400);
    expect(updates).toEqual([]);
  });

  test('solo la toca quien gestiona la competición', async () => {
    const updates = setup({ organizer: 'otra-persona' });
    const res = await put(BODY);
    expect(res.status).toBeGreaterThanOrEqual(403);
    expect(updates).toEqual([]);
  });
});
