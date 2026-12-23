jest.mock('../../lib/supabaseClients', () => ({
  getServiceClient: jest.fn(),
  getAnonClient: jest.fn(),
}));

jest.mock('../../lib/resolveAuthUser', () => ({ resolveAuthUser: jest.fn() }));

const express = require('express');
const request = require('supertest');
const { getServiceClient } = require('../../lib/supabaseClients');
const { resolveAuthUser } = require('../../lib/resolveAuthUser');
const goRoute = require('../../routes/go');

function buildApp() {
  const app = express();
  app.use('/api/go', goRoute);
  return app;
}

function mockDb({ offer, insert }) {
  getServiceClient.mockReturnValue({
    from(table) {
      if (table === 'catalog_shop_offers') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: offer, error: null }),
            }),
          }),
        };
      }
      if (table === 'catalog_shop_offer_clicks') {
        return { insert };
      }
      throw new Error(`tabla inesperada ${table}`);
    },
  });
}

const OFFER_IN_STOCK = {
  id: 'offer-1',
  catalog_item_id: 'item-1',
  product_url: 'https://shop.example/p/1',
  in_stock: true,
  catalog_shops: { id: 'shop-1', active: true },
};

describe('GET /api/go/:code', () => {
  const prevFrontend = process.env.FRONTEND_URL;

  beforeEach(() => {
    process.env.FRONTEND_URL = 'https://www.slotdatabase.es';
  });

  afterAll(() => {
    process.env.FRONTEND_URL = prevFrontend;
  });

  test('con stock redirige a la tienda y registra el clic', async () => {
    const insert = jest.fn(() => Promise.resolve({ error: null }));
    mockDb({
      insert,
      offer: {
        id: 'offer-1',
        catalog_item_id: 'item-1',
        product_url: 'https://shop.example/p/1',
        in_stock: true,
        last_checked_at: new Date().toISOString(),
        catalog_shops: { id: 'shop-1', active: true },
      },
    });

    const res = await request(buildApp()).get('/api/go/Ab3kX9p');
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('https://shop.example/p/1');
    expect(insert).toHaveBeenCalledWith([
      expect.objectContaining({ offer_id: 'offer-1' }),
    ]);
  });

  test('sin stock no registra el clic y vuelve a la ficha', async () => {
    const insert = jest.fn(() => Promise.resolve({ error: null }));
    mockDb({
      insert,
      offer: {
        id: 'offer-1',
        catalog_item_id: 'item-1',
        product_url: 'https://shop.example/p/1',
        in_stock: false,
        last_checked_at: new Date().toISOString(),
        catalog_shops: { id: 'shop-1', active: true },
      },
    });

    const res = await request(buildApp()).get('/api/go/Ab3kX9p');
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('https://www.slotdatabase.es/catalogo/item-1');
    expect(insert).not.toHaveBeenCalled();
  });

  test('un código inválido va al catálogo', async () => {
    const res = await request(buildApp()).get('/api/go/no');
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('https://www.slotdatabase.es/catalogo');
  });

  describe('usuario del clic', () => {
    const click = async (cookie) => {
      const insert = jest.fn(() => Promise.resolve({ error: null }));
      mockDb({ insert, offer: { ...OFFER_IN_STOCK, last_checked_at: new Date().toISOString() } });
      const req = request(buildApp()).get('/api/go/Ab3kX9p');
      if (cookie) req.set('Cookie', cookie);
      const res = await req;
      expect(res.status).toBe(302);
      expect(res.headers.location).toBe('https://shop.example/p/1');
      expect(insert).toHaveBeenCalledTimes(1);
      return insert.mock.calls[0][0][0].user_id;
    };

    beforeEach(() => resolveAuthUser.mockReset());

    test('con la cookie del clic guarda el usuario verificado', async () => {
      resolveAuthUser.mockResolvedValue({ user: { id: 'user-1' }, error: null });
      expect(await click('otra=1; sdb_click=tok.en.x')).toBe('user-1');
      expect(resolveAuthUser.mock.calls[0][1]).toBe('tok.en.x');
    });

    test('un token inválido cuenta como clic sin identificar', async () => {
      resolveAuthUser.mockResolvedValue({ user: null, error: { message: 'no' } });
      expect(await click('sdb_click=falso')).toBeNull();
    });

    test('sin cookie no intenta identificar', async () => {
      expect(await click()).toBeNull();
      expect(resolveAuthUser).not.toHaveBeenCalled();
    });
  });
});
