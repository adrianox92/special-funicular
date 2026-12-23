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

test('GET /api/inventory/catalog-suggest no cae en la ruta /:id', async () => {
  mockSupabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });
  const row = {
    id: 'p1', reference_code: 'NSR6528', reference: 'NSR6528', name: 'Corona 28z', brand: 'NSR',
    category: 'crown', teeth: 28, rpm: null, size: null, search_text: 'corona 28z nsr nsr6528',
  };
  const query = { select: () => query, ilike: () => query, order: () => query, limit: async () => ({ data: [row], error: null }) };
  mockSupabase.from.mockReturnValue(query);

  const response = await request(app)
    .get('/api/inventory/catalog-suggest')
    .query({ q: 'corona 28' })
    .set({ Authorization: 'Bearer test-token' });

  expect(response.status).toBe(200);
  expect(mockSupabase.from).toHaveBeenCalledWith('spare_part_catalog');
  expect(response.body.parts).toEqual([expect.objectContaining({ id: 'p1', brand: 'NSR', teeth: 28 })]);
});
