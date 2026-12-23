jest.mock('../../lib/supabaseClients', () => ({
  getServiceClient: jest.fn(),
  getAnonClient: jest.fn(),
}));
jest.mock('../../middleware/auth', () => (req, res, next) => next());
jest.mock('../../lib/licenseAdminAuth', () => ({ assertLicenseAdmin: () => true }));

const express = require('express');
const request = require('supertest');
const { getServiceClient } = require('../../lib/supabaseClients');
const storeListings = require('../../routes/storeListings');

const SHOP_ID = '33333333-3333-4333-8333-333333333333';
const BRAND_ID = '11111111-1111-4111-8111-111111111111';
const app = express().use('/s', storeListings);

/** Consulta encadenable: guarda cada llamada y responde lo que dé `resolve(calls)`. */
function fakeDb(resolvers, getUserById) {
  const queries = [];
  return {
    queries,
    auth: { admin: { getUserById } },
    from(table) {
      const calls = [];
      queries.push({ table, calls });
      const chain = new Proxy({}, {
        get(_, method) {
          if (method === 'then') {
            const result = Promise.resolve(resolvers[table](calls));
            return result.then.bind(result);
          }
          return (...args) => {
            calls.push([method, ...args]);
            return chain;
          };
        },
      });
      return chain;
    },
  };
}

const brandRows = () => ({ data: [{ id: BRAND_ID, name: 'Scalextric' }], error: null });
const rangeOf = (calls) => calls.find(([method]) => method === 'range').slice(1);

const click = (id, userId, offerId = 'offer-1') => ({
  id,
  offer_id: offerId,
  user_id: userId,
  clicked_at: '2026-12-23T10:00:00Z',
  catalog_shop_offers: {
    id: offerId,
    shop_id: SHOP_ID,
    short_code: 'Ab3kX9p',
    in_stock: true,
    catalog_shops: { id: SHOP_ID, name: 'Tienda A', country_code: 'ES' },
    slot_catalog_items: { id: 'item-1', reference: 'E2065', model_name: 'Porsche', manufacturer_id: BRAND_ID },
  },
});

describe('GET /admin/offers', () => {
  test('pagina y filtra por referencia y marca', async () => {
    const db = fakeDb({
      catalog_shop_offers: () => ({
        data: [{ id: 'o1', slot_catalog_items: { reference: 'E_20', manufacturer_id: BRAND_ID } }],
        count: 60,
        error: null,
      }),
      slot_catalog_brands: brandRows,
    });
    getServiceClient.mockReturnValue(db);

    const res = await request(app).get('/s/admin/offers')
      .query({ shop_id: SHOP_ID, stock: 'in', page: 2, reference: 'e_2', brand_id: BRAND_ID });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ page: 2, total: 60, total_pages: 3 });
    expect(res.body.offers[0]).toMatchObject({ reference: 'E_20', manufacturer: 'Scalextric' });
    const { calls } = db.queries[0];
    expect(rangeOf(calls)).toEqual([25, 49]);
    expect(calls).toContainEqual(['ilike', 'slot_catalog_items.reference', '%e\\_2%']);
    expect(calls).toContainEqual(['eq', 'slot_catalog_items.manufacturer_id', BRAND_ID]);
  });

  test('si la página ya no existe devuelve la primera', async () => {
    getServiceClient.mockReturnValue(fakeDb({
      catalog_shop_offers: (calls) => (rangeOf(calls)[0] > 0
        ? { data: null, count: null, error: { code: 'PGRST103', message: 'range' } }
        : { data: [], count: 0, error: null }),
    }));
    const res = await request(app).get('/s/admin/offers').query({ shop_id: SHOP_ID, page: 9 });
    expect(res.status).toBe(200);
    expect(res.body.page).toBe(1);
  });

  test('rechaza una marca que no es UUID', async () => {
    getServiceClient.mockReturnValue(fakeDb({}));
    const res = await request(app).get('/s/admin/offers').query({ shop_id: SHOP_ID, brand_id: 'x' });
    expect(res.status).toBe(400);
  });
});

describe('GET /admin/clicks', () => {
  test('cuenta más de 1000 clics y separa los de usuarios con sesión', async () => {
    const all = Array.from({ length: 1200 }, (_, i) => click(`c${i}`, i < 3 ? `user-${i % 2}` : null));
    getServiceClient.mockReturnValue(fakeDb({
      catalog_shop_offer_clicks: (calls) => {
        const [from, to] = rangeOf(calls);
        return { data: all.slice(from, to + 1), error: null };
      },
      slot_catalog_brands: brandRows,
    }));

    const res = await request(app).get('/s/admin/clicks');
    expect(res.status).toBe(200);
    expect(res.body.totals).toEqual({ clicks: 1200, user_clicks: 3, anonymous_clicks: 1197, users: 2 });
    expect(res.body.stats).toHaveLength(1);
    expect(res.body.stats[0]).toMatchObject({
      click_count: 1200,
      user_click_count: 3,
      catalog_item: { reference: 'E2065', manufacturer: 'Scalextric' },
    });
    expect(res.body.shops[0]).toMatchObject({ shop_name: 'Tienda A', click_count: 1200 });
  });
});

describe('GET /admin/clicks/log', () => {
  test('usa el periodo pedido y rechaza uno inválido', async () => {
    const db = fakeDb({ catalog_shop_offer_clicks: () => ({ data: [], count: 0, error: null }) });
    getServiceClient.mockReturnValue(db);
    const from = '2026-12-01T00:00:00.000Z';
    const to = '2026-12-23T00:00:00.000Z';
    await request(app).get('/s/admin/clicks/log').query({ from, to });
    expect(db.queries[0].calls).toContainEqual(['gte', 'clicked_at', from]);
    expect(db.queries[0].calls).toContainEqual(['lt', 'clicked_at', to]);
    const bad = await request(app).get('/s/admin/clicks/log').query({ from: to, to: from });
    expect(bad.status).toBe(400);
  });

  test('dice quién pulsó y deja sin usuario los clics anónimos', async () => {
    const getUserById = jest.fn(async (id) => ({
      data: { user: { id, email: 'ana@example.com', user_metadata: { full_name: 'Ana' } } },
    }));
    getServiceClient.mockReturnValue(fakeDb({
      catalog_shop_offer_clicks: () => ({
        data: [click('c1', 'user-1'), click('c2', 'user-1'), click('c3', null)],
        count: 3,
        error: null,
      }),
      slot_catalog_brands: brandRows,
    }, getUserById));

    const res = await request(app).get('/s/admin/clicks/log');
    expect(res.status).toBe(200);
    expect(res.body.clicks.map((row) => row.user?.email ?? null))
      .toEqual(['ana@example.com', 'ana@example.com', null]);
    expect(getUserById).toHaveBeenCalledTimes(1);
  });

  test('filtra solo clics con sesión', async () => {
    const db = fakeDb({ catalog_shop_offer_clicks: () => ({ data: [], count: 0, error: null }) });
    getServiceClient.mockReturnValue(db);
    await request(app).get('/s/admin/clicks/log').query({ who: 'user' });
    expect(db.queries[0].calls).toContainEqual(['not', 'user_id', 'is', null]);
    const bad = await request(app).get('/s/admin/clicks/log').query({ who: 'otro' });
    expect(bad.status).toBe(400);
  });
});
