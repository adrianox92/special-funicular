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
const { createCatalogDb } = require('../mocks/catalogDb');
const { resetCatalogSearchStore } = require('../../lib/catalogSearchStore');
const { clearPublicCatalogCache } = require('../../routes/publicCatalog');

const CHROME =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

const renault = Array.from({ length: 241 }, (_, i) => ({
  id: `r5-${String(i).padStart(3, '0')}`,
  reference: `T${1000 + i}`,
  manufacturer_id: i % 2 ? 'fly' : 'nsr',
  model_name: `Renault 5 Turbo ${i % 3 ? 'AW' : 'SW'}`,
  car_make: 'Renault',
  car_model: '5',
  commercial_release_year: 1990 + (i % 30),
  discontinued: i % 2 === 1,
  updated_at: '2026-01-01T00:00:00Z',
}));
const clio = { id: 'clio', reference: 'C9', manufacturer_id: 'fly', model_name: 'Renault Clio', updated_at: '2026-01-01T00:00:00Z' };

beforeEach(() => {
  jest.clearAllMocks();
  process.env.CATALOG_BOT_GATE = 'off';
  resetCatalogSearchStore();
  clearPublicCatalogCache();
  mockSupabase.auth.getUser.mockResolvedValue({
    data: { user: { id: 'user-1', email: 'user@example.com' } },
    error: null,
  });
  const db = createCatalogDb({
    items: [...renault, clio],
    brands: [{ id: 'fly', name: 'Fly' }, { id: 'nsr', name: 'NSR' }],
    ratings: [{ catalog_item_id: 'r5-100', user_id: 'u', rating: 5 }],
  });
  mockSupabase.from.mockImplementation((table) => db.from(table));
});

const get = (url, query) =>
  request(app).get(url).query(query).set('Authorization', 'Bearer t').set('User-Agent', CHROME).expect(200);

describe('GET /api/catalog/search', () => {
  test('las 241 referencias de Renault 5 son accesibles página a página', async () => {
    const ids = new Set();
    for (let page = 1; page <= 5; page += 1) {
      const { body } = await get('/api/catalog/search', { q: 'Renault 5', page, limit: 50 });
      expect(body).toMatchObject({ total: 241, totalPages: 5, partial: false });
      body.items.forEach((item) => ids.add(item.id));
    }
    expect(ids.size).toBe(241);
    expect(ids.has('clio')).toBe(false);
  });

  test('sin texto no lee nada y el tamaño de página tiene tope', async () => {
    const empty = await get('/api/catalog/search', { q: ' ' });
    expect(empty.body.items).toEqual([]);
    expect(mockSupabase.from).not.toHaveBeenCalledWith('slot_catalog_items');
    const big = await get('/api/catalog/search', { q: 'renault', limit: 9999 });
    expect(big.body.items).toHaveLength(50);
  });
});

describe('GET /api/catalog/suggest-for-vehicle', () => {
  test('propone 12, agrupa variantes y dice cuántas hay', async () => {
    const { body } = await get('/api/catalog/suggest-for-vehicle', { model: 'Renault 5' });
    expect(body.items).toHaveLength(12);
    expect(body.total).toBe(241);
    expect(body.groups.some((g) => g.variant_group)).toBe(true);
  });

  test('un fabricante que no encaja no impide encontrar el modelo', async () => {
    const { body } = await get('/api/catalog/suggest-for-vehicle', { manufacturer: 'Otra', model: 'Renault Clio' });
    expect(body.items.map((i) => i.id)).toEqual(['clio']);
  });

  test('la referencia exacta va la primera', async () => {
    const { body } = await get('/api/catalog/suggest-for-vehicle', { model: 'Renault 5', reference: 'T1100' });
    expect(body.items[0].id).toBe('r5-100');
  });
});

describe('GET /api/public/catalog/items con texto', () => {
  const url = '/api/public/catalog/items';

  test('combina el texto con los filtros', async () => {
    const { body } = await get(url, { q: 'fly renault 5', discontinued: 'true', year_from: 2000, year_to: 2005 });
    const expected = renault.filter(
      (r) => r.manufacturer_id === 'fly' && r.commercial_release_year >= 2000 && r.commercial_release_year <= 2005,
    );
    expect(body.total).toBe(expected.length);
    expect(body.items.every((i) => i.manufacturer === 'Fly')).toBe(true);
  });

  test('ordena por año y por valoración', async () => {
    const byYear = await get(url, { q: 'renault 5', sort: 'year_desc' });
    expect(byYear.body.items[0].commercial_release_year).toBe(2019);
    const byRating = await get(url, { q: 'renault 5', sort: 'rating_desc' });
    expect(byRating.body.items[0].id).toBe('r5-100');
  });
});
