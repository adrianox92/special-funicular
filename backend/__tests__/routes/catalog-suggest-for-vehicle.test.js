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

describe('GET /api/catalog/suggest-for-vehicle', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSupabase.auth.getUser.mockResolvedValue({
      data: { user: { id: 'user-1', email: 'user@example.com' } },
      error: null,
    });
  });

  test('sin query suficiente no consulta y no bloquea', async () => {
    const res = await request(app)
      .get('/api/catalog/suggest-for-vehicle')
      .query({ manufacturer: 'NSR' })
      .set('Authorization', 'Bearer test-token');
    expect(res.status).toBe(200);
    expect(res.body.items).toEqual([]);
    expect(mockSupabase.from).not.toHaveBeenCalled();
  });
});
