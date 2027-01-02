const { createShortCode, ALPHABET } = require('../../lib/shortCode');
const { isPublicOffer, nextOfferPrices, indexCatalog, runShopOfferBatch, pickRechecks, pickDiscoveries, runShopOfferLookup, offerFieldsChanged } = require('../../lib/shopOfferSync');
const { buildShopOfferReport, publicShopOfferResult } = require('../../lib/shopOfferReport');
const { resolveGoTarget } = require('../../lib/goTarget');
const { validateShopInput, validateManualOffer, validateOfferPatch } = require('../../lib/shopInput');
const { registerAdapter, clearAdapters, getAdapter } = require('../../lib/shopAdapters');
const testAdapter = require('../../lib/shopAdapters/testAdapter');
const { fetchShopPage, SHOP_USER_AGENT } = require('../../lib/shopAdapters/fetchShopPage');

describe('shortCode', () => {
  test('tiene 7 caracteres del alfabeto legible', () => {
    const code = createShortCode(() => Buffer.from([0, 1, 2, 3, 4, 5, 6]));
    expect(code).toHaveLength(7);
    for (const char of code) expect(ALPHABET).toContain(char);
    expect(code).not.toMatch(/[01Ol]/);
  });
});

describe('isPublicOffer', () => {
  const now = new Date('2026-11-04T12:00:00.000Z');
  const shop = { active: true };

  test('exige stock, tienda activa y revisión de los últimos 8 días', () => {
    expect(isPublicOffer({
      in_stock: true,
      last_checked_at: '2026-11-01T12:00:00.000Z',
    }, shop, now)).toBe(true);

    expect(isPublicOffer({
      in_stock: false,
      last_checked_at: '2026-11-04T11:00:00.000Z',
    }, shop, now)).toBe(false);

    expect(isPublicOffer({
      in_stock: true,
      last_checked_at: '2026-10-01T12:00:00.000Z',
    }, shop, now)).toBe(false);

    expect(isPublicOffer({
      in_stock: true,
      last_checked_at: '2026-11-04T11:00:00.000Z',
    }, { active: false }, now)).toBe(false);
  });
});

describe('resolveGoTarget', () => {
  const now = new Date('2026-11-04T12:00:00.000Z');

  test('cuenta el clic y sale a la tienda si hay stock reciente', () => {
    const target = resolveGoTarget({
      offer: {
        catalog_item_id: 'item-1',
        product_url: 'https://shop.example/p/1',
        in_stock: true,
        last_checked_at: '2026-11-03T12:00:00.000Z',
      },
      shop: { active: true },
      now,
      frontendBase: 'https://www.slotdatabase.es',
    });
    expect(target).toEqual({
      redirect: 'https://shop.example/p/1',
      recordClick: true,
    });
  });

  test('sin stock no cuenta el clic y vuelve a la ficha', () => {
    const target = resolveGoTarget({
      offer: {
        catalog_item_id: 'item-1',
        product_url: 'https://shop.example/p/1',
        in_stock: false,
        last_checked_at: '2026-11-03T12:00:00.000Z',
      },
      shop: { active: true },
      now,
      frontendBase: 'https://www.slotdatabase.es/',
    });
    expect(target).toEqual({
      redirect: 'https://www.slotdatabase.es/catalogo/item-1',
      recordClick: false,
    });
  });
});

describe('validateShopInput', () => {
  test('la marca de tienda oficial solo cambia si se envía', () => {
    const shop = { name: 'Scalextric', country_code: 'ES', adapter_key: 'scalextric' };
    expect(validateShopInput(shop).value).not.toHaveProperty('is_brand_store');
    expect(validateShopInput({ ...shop, is_brand_store: true }).value.is_brand_store).toBe(true);
    expect(validateShopInput({ ...shop, is_brand_store: false }).value.is_brand_store).toBe(false);
  });

  test('exige nombre, país y adaptador', () => {
    const bad = validateShopInput({ name: '  ', country_code: 'es', adapter_key: '' });
    expect(bad.ok).toBe(false);

    const ok = validateShopInput({
      name: ' Slot Norte ',
      country_code: 'es',
      adapter_key: 'slot-norte',
      logo_url: 'https://cdn.example/logo.png',
      site_url: '',
    });
    expect(ok.ok).toBe(true);
    expect(ok.value).toMatchObject({
      name: 'Slot Norte',
      country_code: 'ES',
      adapter_key: 'slot-norte',
      logo_url: 'https://cdn.example/logo.png',
      site_url: null,
      currency: 'EUR',
      active: true,
    });
  });
});

describe('validateManualOffer', () => {
  const shopId = '11111111-1111-4111-8111-111111111111';

  test('acepta una coma decimal y deja el stock marcado por defecto', () => {
    const ok = validateManualOffer({
      shop_id: shopId,
      reference: ' E2065 ',
      product_url: 'https://trofeslot.com/producto/porsche/',
      price: '53,90',
    });
    expect(ok.ok).toBe(true);
    expect(ok.value).toMatchObject({
      reference: 'E2065',
      price: 53.9,
      in_stock: true,
    });
  });

  test('sin stock el precio puede quedar vacío', () => {
    const ok = validateManualOffer({
      shop_id: shopId,
      reference: 'E2065',
      product_url: 'https://trofeslot.com/producto/porsche/',
      price: '',
      in_stock: false,
    });
    expect(ok.ok).toBe(true);
    expect(ok.value.price).toBeNull();
    expect(ok.value.in_stock).toBe(false);
  });

  test('con stock exige precio', () => {
    const bad = validateManualOffer({
      shop_id: shopId,
      reference: 'E2065',
      product_url: 'https://trofeslot.com/producto/porsche/',
      price: '',
      in_stock: true,
    });
    expect(bad.ok).toBe(false);
    expect(bad.errors[0]).toMatch(/precio/i);
  });

  test('acepta la ficha elegida cuando hay varias marcas', () => {
    const itemId = '22222222-2222-4222-8222-222222222222';
    const ok = validateManualOffer({
      shop_id: shopId,
      reference: 'E2065',
      catalog_item_id: itemId,
      product_url: 'https://trofeslot.com/producto/porsche/',
      price: '53.90',
    });
    expect(ok.ok).toBe(true);
    expect(ok.value.catalog_item_id).toBe(itemId);
  });
});

describe('validateOfferPatch', () => {
  test('cambia el precio y el stock por separado', () => {
    expect(validateOfferPatch({ price: '42,50' }).value).toEqual({ price: 42.5 });
    expect(validateOfferPatch({ in_stock: false }).value).toEqual({ in_stock: false });
    expect(validateOfferPatch({}).ok).toBe(false);
  });

  test('un precio más bajo conserva el anterior para mostrar el descuento', () => {
    const parsed = validateOfferPatch({ price: '42,50' });
    expect(nextOfferPrices({
      price: parsed.value.price,
      existingPrice: 53.9,
      existingPrevious: null,
    })).toEqual({ price: 42.5, previous_price: 53.9 });
  });
});

describe('indexCatalog', () => {
  test('un alias apunta a la ficha canónica y no pisa otra referencia', () => {
    const byCode = indexCatalog([
      { id: 'item-a', reference: 'C4034', aliases: ['SC-6224RS', '27131'] },
      { id: 'item-b', reference: '27131', aliases: [] },
    ]);
    expect(byCode.get('C4034').id).toBe('item-a');
    expect(byCode.get('SC6224RS').id).toBe('item-a');
    expect(byCode.get('27131').id).toBe('item-b');
  });
});

describe('runShopOfferBatch', () => {
  beforeEach(() => {
    clearAdapters();
    registerAdapter(testAdapter);
  });

  afterEach(() => clearAdapters());

  test('marca sin stock, no toca last_checked_at si la tienda falla, y descubre por referencia', async () => {
    const updates = [];
    const inserts = [];
    const cursors = [];
    const io = {
      listActiveShops: async () => ([
        {
          id: 'shop-1',
          name: 'Evotec',
          adapter_key: 'test',
          currency: 'EUR',
          active: true,
          discover_after_id: null,
        },
        {
          id: 'shop-2',
          name: 'Slot Norte',
          adapter_key: 'desconocido',
          currency: 'EUR',
          active: true,
          discover_after_id: null,
        },
      ]),
      listStockedOffers: async () => [],
      listShopOffers: async () => ([
        {
          id: 'off-ok',
          shop_id: 'shop-1',
          catalog_item_id: 'item-ok',
          product_url: 'https://shop.example/p/live',
          in_stock: false,
          slot_catalog_items: { reference: 'LIVE1', model_name: 'Porsche', manufacturer: 'Scalextric' },
        },
        {
          id: 'off-oos',
          shop_id: 'shop-1',
          catalog_item_id: 'item-oos',
          product_url: 'https://shop.example/p/oos',
          in_stock: true,
          slot_catalog_items: { reference: 'OOS1', model_name: 'Audi', manufacturer: 'Slot.it' },
        },
        { id: 'off-fail', shop_id: 'shop-1', product_url: 'https://shop.example/p/fail', in_stock: true },
        {
          id: 'off-gone',
          shop_id: 'shop-1',
          catalog_item_id: 'item-gone',
          product_url: 'https://shop.example/p/gone',
          in_stock: true,
          slot_catalog_items: { reference: 'GONE1' },
        },
      ]),
      updateOffer: async (id, patch) => { updates.push({ id, patch }); },
      listCatalogReferences: async () => ([
        { id: 'item-1', reference: 'C4034', ean: null, manufacturer: 'Scalextric' },
        { id: 'item-2', reference: 'MISS', ean: null, manufacturer: 'Scalextric' },
      ]),
      insertOffer: async (row) => { inserts.push(row); },
      setDiscoverCursor: async (shopId, cursor) => { cursors.push({ shopId, cursor }); },
    };

    const summary = await runShopOfferBatch({
      io,
      getAdapter,
      now: new Date('2026-11-04T12:00:00.000Z'),
      discoverPerShop: 20,
      pauseMs: 0,
      newShortCode: () => 'Ab3kX9p',
    });

    expect(summary.skipped_shops).toBe(1);
    expect(summary.shops).toBe(1);
    expect(summary.errors).toBe(1);
    expect(summary.discovered).toBe(1);

    const byId = Object.fromEntries(updates.map((row) => [row.id, row.patch]));
    expect(byId['off-ok']).toMatchObject({ in_stock: true, price: 21.5, last_check_error: null });
    expect(byId['off-oos']).toMatchObject({ in_stock: false });
    expect(byId['off-gone']).toMatchObject({ in_stock: false });
    expect(byId['off-fail'].last_check_error).toBe('timeout');
    expect(byId['off-fail'].last_checked_at).toBeUndefined();
    expect(byId['off-fail'].in_stock).toBeUndefined();

    expect(inserts).toHaveLength(1);
    expect(inserts[0]).toMatchObject({
      shop_id: 'shop-1',
      catalog_item_id: 'item-1',
      in_stock: true,
      short_code: 'Ab3kX9p',
      product_url: 'https://shop.example/p/C4034',
    });
    // Ninguna estaba en stock en otra tienda: el turno no avanza.
    expect(cursors).toEqual([]);
    expect(summary.skipped).toEqual([{
      name: 'Slot Norte',
      adapter_key: 'desconocido',
      reason: 'No hay adaptador registrado para «desconocido»',
    }]);
    expect(summary.created).toEqual([expect.objectContaining({
      shop: 'Evotec',
      catalog_item_id: 'item-1',
      reference: 'C4034',
      manufacturer: 'Scalextric',
      in_stock: true,
    })]);
    expect(summary.withdrawn.map((row) => row.reference).sort()).toEqual(['GONE1', 'OOS1']);
  });

  test('omite una tienda que necesita Chrome si no está instalado, sin contarlo como error', async () => {
    const listProducts = jest.fn(async () => {
      throw new Error('Slotmania pide Chrome para pasar Cloudflare');
    });
    registerAdapter({
      key: 'slotmania',
      requiresChrome: true,
      findByReference: async () => {
        throw new Error('Slotmania pide Chrome para pasar Cloudflare');
      },
      checkProduct: async () => {
        throw new Error('no debería llamarse');
      },
      listProducts,
    });
    const io = {
      listActiveShops: async () => ([
        {
          id: 'shop-slotmania',
          name: 'Slotmania',
          adapter_key: 'slotmania',
          currency: 'EUR',
          active: true,
        },
        {
          id: 'shop-1',
          name: 'Evotec',
          adapter_key: 'test',
          currency: 'EUR',
          active: true,
        },
      ]),
      listStockedOffers: async () => [],
      listShopOffers: async () => [],
      listCatalogReferences: async () => [],
      updateOffer: async () => {},
      insertOffer: async () => {},
      setDiscoverCursor: async () => {},
    };

    const summary = await runShopOfferBatch({
      io,
      getAdapter,
      chromeAvailable: () => false,
      pauseMs: 0,
    });

    expect(listProducts).not.toHaveBeenCalled();
    expect(summary.shops).toBe(1);
    expect(summary.skipped_shops).toBe(1);
    expect(summary.errors).toBe(0);
    expect(summary.error_details).toEqual([]);
    expect(summary.skipped).toEqual([{
      name: 'Slotmania',
      adapter_key: 'slotmania',
      reason: 'Esta tienda necesita Chrome y no está instalado',
    }]);
  });

  test('sincroniza la tienda que necesita Chrome cuando sí está instalado', async () => {
    const listProducts = jest.fn(async () => ([
      {
        sku: 'SC6455',
        productUrl: 'https://slotmania.es/es/coches/11632-ford-rs200.html',
        price: 60.8,
        currency: 'EUR',
        inStock: true,
      },
    ]));
    registerAdapter({
      key: 'slotmania',
      requiresChrome: true,
      findByReference: async () => null,
      checkProduct: async () => null,
      listProducts,
    });
    const inserts = [];
    const io = {
      listActiveShops: async () => ([{
        id: 'shop-slotmania',
        name: 'Slotmania',
        adapter_key: 'slotmania',
        currency: 'EUR',
        active: true,
      }]),
      listStockedOffers: async () => [],
      listShopOffers: async () => [],
      listCatalogReferences: async () => ([
        { id: 'item-1', reference: 'SC6455', ean: null, manufacturer: 'Scalextric' },
      ]),
      updateOffer: async () => {},
      insertOffer: async (row) => { inserts.push(row); },
      setDiscoverCursor: async () => {},
    };

    const summary = await runShopOfferBatch({
      io,
      getAdapter,
      chromeAvailable: () => true,
      pauseMs: 0,
      newShortCode: () => 'Ab3kX9p',
    });

    expect(listProducts).toHaveBeenCalled();
    expect(summary.shops).toBe(1);
    expect(summary.skipped_shops).toBe(0);
    expect(summary.skipped).toEqual([]);
    expect(summary.errors).toBe(0);
    expect(inserts).toHaveLength(1);
    expect(inserts[0]).toMatchObject({
      shop_id: 'shop-slotmania',
      catalog_item_id: 'item-1',
      in_stock: true,
    });
  });
});

describe('nextOfferPrices', () => {
  test('guarda el precio anterior solo cuando el nuevo es más bajo', () => {
    expect(nextOfferPrices({
      price: 67.5,
      regularPrice: 75,
      existingPrice: 80,
      existingPrevious: null,
    })).toEqual({ price: 67.5, previous_price: 75 });

    expect(nextOfferPrices({
      price: 70,
      existingPrice: 80,
      existingPrevious: null,
    })).toEqual({ price: 70, previous_price: 80 });

    expect(nextOfferPrices({
      price: 90,
      existingPrice: 80,
      existingPrevious: 100,
    })).toEqual({ price: 90, previous_price: null });

    expect(nextOfferPrices({
      price: 70,
      existingPrice: 70,
      existingPrevious: 80,
    })).toEqual({ price: 70, previous_price: 80 });
  });
});

describe('runShopOfferBatch listing', () => {
  afterEach(() => clearAdapters());

  test('lee el listado completo y marca ausentes como sin stock', async () => {
    clearAdapters();
    registerAdapter({
      key: 'woo-test',
      async listProducts() {
        return [
          {
            sku: 'Referencia: C4034',
            productUrl: 'https://shop.example/p/C4034',
            price: 10,
            regularPrice: 12,
            currency: 'EUR',
            inStock: true,
          },
          {
            sku: 'OLD1',
            productUrl: 'https://shop.example/p/old',
            price: 8,
            currency: 'EUR',
            inStock: false,
          },
        ];
      },
      async findByReference() {
        throw new Error('no buscar por referencia');
      },
      async checkProduct() {
        throw new Error('no recheck html');
      },
    });

    const updates = [];
    const inserts = [];
    const io = {
      listActiveShops: async () => ([{
        id: 'shop-woo',
        adapter_key: 'woo-test',
        currency: 'EUR',
        active: true,
        discover_after_id: null,
      }]),
      listCatalogReferences: async () => ([
        { id: 'item-1', reference: 'C4034' },
        { id: 'item-2', reference: 'OLD1' },
        { id: 'item-3', reference: 'AUSENTE' },
      ]),
      listShopOffers: async () => ([
        { id: 'off-1', catalog_item_id: 'item-1', price: 15, previous_price: null, in_stock: true },
        { id: 'off-3', catalog_item_id: 'item-3', price: 20, previous_price: null, in_stock: true },
      ]),
      findOffer: async (_shopId, itemId) => (
        itemId === 'item-1'
          ? { id: 'off-1', price: 15, previous_price: null }
          : null
      ),
      updateOffer: async (id, patch) => { updates.push({ id, patch }); },
      insertOffer: async (row) => { inserts.push(row); },
      setDiscoverCursor: async () => { throw new Error('no mueve el cursor'); },
    };

    const summary = await runShopOfferBatch({
      io,
      getAdapter,
      now: new Date('2026-11-04T12:00:00.000Z'),
      newShortCode: () => 'Ab3kX9p',
    });

    expect(summary).toMatchObject({ discovered: 1, out_of_stock: 2, errors: 0 });
    const byId = Object.fromEntries(updates.map((row) => [row.id, row.patch]));
    expect(byId['off-1']).toMatchObject({ price: 10, previous_price: 12, in_stock: true });
    expect(byId['off-3']).toMatchObject({ in_stock: false });
    expect(inserts[0]).toMatchObject({
      catalog_item_id: 'item-2',
      price: 8,
      previous_price: null,
      in_stock: false,
    });
  });

  test('un listado vacío no da por agotado el resto', async () => {
    clearAdapters();
    registerAdapter({
      key: 'woo-test',
      async listProducts() {
        return [];
      },
      async findByReference() {
        return null;
      },
      async checkProduct() {
        return null;
      },
    });
    const io = {
      listActiveShops: async () => ([{
        id: 'shop-woo',
        adapter_key: 'woo-test',
        currency: 'EUR',
        active: true,
      }]),
      listShopOffers: async () => {
        throw new Error('no debe marcar ausencias');
      },
    };

    const summary = await runShopOfferBatch({ io, getAdapter });
    expect(summary.errors).toBe(1);
    expect(summary.out_of_stock).toBe(0);
  });

  test('un alias del listado mantiene la oferta en stock', async () => {
    clearAdapters();
    registerAdapter({
      key: 'woo-test',
      async listProducts() {
        return [{
          sku: 'SC-6224RS',
          productUrl: 'https://shop.example/p/sc',
          price: 80,
          currency: 'EUR',
          inStock: true,
        }];
      },
      async findByReference() {
        return null;
      },
      async checkProduct() {
        return null;
      },
    });
    const updates = [];
    const io = {
      listActiveShops: async () => ([{
        id: 'shop-woo',
        adapter_key: 'woo-test',
        currency: 'EUR',
        active: true,
      }]),
      listCatalogReferences: async () => ([{
        id: 'item-1',
        reference: 'C4034',
        aliases: ['SC-6224RS'],
      }]),
      listShopOffers: async () => ([{
        id: 'off-1',
        catalog_item_id: 'item-1',
        product_url: 'https://shop.example/p/old',
        price: 90,
        previous_price: null,
        in_stock: true,
      }]),
      findOffer: async () => ({ id: 'off-1', price: 90, previous_price: null, in_stock: true }),
      updateOffer: async (id, patch) => { updates.push({ id, patch }); },
      insertOffer: async () => { throw new Error('no inserta otra'); },
      setDiscoverCursor: async () => {},
    };

    const summary = await runShopOfferBatch({ io, getAdapter, pauseMs: 0 });

    expect(summary.withdrawn).toEqual([]);
    expect(updates.find((row) => row.id === 'off-1').patch).toMatchObject({
      in_stock: true,
      price: 80,
      previous_price: 90,
    });
  });

  test('un chasis con la misma referencia no sustituye al coche', async () => {
    clearAdapters();
    registerAdapter({
      key: 'woo-test',
      async listProducts() {
        return [
          {
            sku: 'RS0060',
            productUrl: 'https://evotecshop.com/en/chasis/9265-chasis-p-bancada.html',
            price: 7.5,
            currency: 'EUR',
            inStock: true,
            name: 'Chasis P Bancada externa',
          },
          {
            sku: 'RS0060',
            productUrl: 'https://shop.example/ferrari-333',
            price: 70,
            currency: 'EUR',
            inStock: true,
            name: 'Ferrari 333SP Twin Pack',
          },
        ];
      },
      async findByReference() {
        throw new Error('no buscar por referencia');
      },
      async checkProduct() {
        return null;
      },
    });
    const inserts = [];
    const updates = [];
    const io = {
      listActiveShops: async () => ([{
        id: 'shop-woo',
        adapter_key: 'woo-test',
        currency: 'EUR',
        active: true,
      }]),
      listCatalogReferences: async () => ([{
        id: 'item-1',
        reference: 'RS0060',
        model_name: 'Ferrari 333SP',
        manufacturer: 'Revoslot',
      }]),
      listShopOffers: async () => ([{
        id: 'off-chassis',
        catalog_item_id: 'item-1',
        product_url: 'https://evotecshop.com/en/chasis/9265-chasis-p-bancada.html',
        price: 7.5,
        previous_price: null,
        in_stock: true,
      }]),
      findOffer: async () => ({ id: 'off-chassis', price: 7.5, previous_price: null, in_stock: true }),
      updateOffer: async (id, patch) => { updates.push({ id, patch }); },
      insertOffer: async (row) => { inserts.push(row); },
      setDiscoverCursor: async () => { throw new Error('no mueve el cursor'); },
    };

    const summary = await runShopOfferBatch({
      io,
      getAdapter,
      now: new Date('2026-11-14T06:00:00.000Z'),
      newShortCode: () => 'Ab3kX9p',
    });

    expect(inserts).toEqual([]);
    expect(summary.errors).toBe(0);
    expect(updates).toHaveLength(1);
    expect(updates[0].patch).toMatchObject({
      product_url: 'https://shop.example/ferrari-333',
      price: 70,
      in_stock: true,
    });
  });

  test('una referencia en stock se busca en las demás tiendas', async () => {
    clearAdapters();
    const calls = [];
    registerAdapter({
      key: 'list-a',
      async listProducts() {
        return [{
          sku: 'E2055',
          productUrl: 'https://a.example/e2055',
          price: 50,
          currency: 'EUR',
          inStock: true,
        }];
      },
      async findByReference() {
        throw new Error('el listado no busca');
      },
      async checkProduct() {
        return null;
      },
    });
    registerAdapter({
      key: 'search-b',
      async findByReference(query) {
        calls.push(query.reference);
        return {
          productUrl: 'https://b.example/e2055',
          price: 48,
          currency: 'EUR',
          inStock: true,
        };
      },
      async checkProduct() {
        return null;
      },
    });
    const inserts = [];
    const io = {
      listActiveShops: async () => ([
        { id: 'a', name: 'A', adapter_key: 'list-a', currency: 'EUR', active: true },
        { id: 'b', name: 'B', adapter_key: 'search-b', currency: 'EUR', active: true },
      ]),
      listCatalogReferences: async () => [{ id: 'item-1', reference: 'E2055', manufacturer: 'Fly' }],
      listStockedOffers: async () => [{ catalog_item_id: 'item-1', created_at: null }],
      listShopOffers: async () => [],
      findOffer: async () => null,
      insertOffer: async (row) => { inserts.push(row); },
      updateOffer: async () => {},
      setDiscoverCursor: async () => {},
    };

    const summary = await runShopOfferBatch({
      io,
      getAdapter,
      pauseMs: 0,
      newShortCode: () => 'Ab3kX9p',
    });

    expect(calls).toEqual(['E2055']);
    expect(inserts.map((row) => row.shop_id).sort()).toEqual(['a', 'b']);
    expect(summary.discovered).toBe(2);
  });

  test('no repite la búsqueda si la otra tienda ya tiene oferta', async () => {
    clearAdapters();
    const calls = [];
    registerAdapter({
      key: 'list-a',
      async listProducts() {
        return [{
          sku: 'E2055',
          productUrl: 'https://a.example/e2055',
          price: 50,
          currency: 'EUR',
          inStock: true,
        }];
      },
      async findByReference() {
        return null;
      },
      async checkProduct() {
        return null;
      },
    });
    registerAdapter({
      key: 'search-b',
      async findByReference(query) {
        calls.push(query.reference);
        return null;
      },
      async checkProduct() {
        return null;
      },
    });
    const io = {
      listActiveShops: async () => ([
        { id: 'a', name: 'A', adapter_key: 'list-a', currency: 'EUR', active: true },
        { id: 'b', name: 'B', adapter_key: 'search-b', currency: 'EUR', active: true },
      ]),
      listCatalogReferences: async () => [{ id: 'item-1', reference: 'E2055' }],
      listStockedOffers: async () => [{ catalog_item_id: 'item-1', created_at: null }],
      listShopOffers: async (shopId) => (shopId === 'b'
        ? [{ id: 'off-b', shop_id: 'b', catalog_item_id: 'item-1', product_url: 'https://b.example/e2055', in_stock: true }]
        : []),
      insertOffer: async () => {},
      updateOffer: async () => {},
      setDiscoverCursor: async () => {},
    };

    await runShopOfferBatch({ io, getAdapter, pauseMs: 0 });
    expect(calls).toEqual([]);
  });

  test('no hace findOffer por producto y solo escribe lo que cambia', async () => {
    clearAdapters();
    registerAdapter({
      key: 'woo-test',
      async listProducts() {
        return [{
          sku: 'C4034',
          productUrl: 'https://shop.example/p/C4034',
          price: 10,
          currency: 'EUR',
          inStock: true,
        }];
      },
      async findByReference() { return null; },
      async checkProduct() { return null; },
    });
    const writes = [];
    const findOffer = jest.fn(async () => { throw new Error('no findOffer por producto'); });
    const io = {
      listActiveShops: async () => ([{
        id: 'shop-woo',
        adapter_key: 'woo-test',
        currency: 'EUR',
        active: true,
      }]),
      listCatalogReferences: async () => [{ id: 'item-1', reference: 'C4034' }],
      listShopOffers: async () => ([{
        id: 'off-1',
        catalog_item_id: 'item-1',
        product_url: 'https://shop.example/p/C4034',
        price: 10,
        previous_price: null,
        currency: 'EUR',
        in_stock: true,
        short_code: 'Ab3kX9p',
      }]),
      findOffer,
      applyOfferWrites: async (payload) => { writes.push(payload); },
      updateOffer: async () => { throw new Error('no update suelto'); },
      insertOffer: async () => { throw new Error('no insert suelto'); },
      setDiscoverCursor: async () => {},
    };

    await runShopOfferBatch({ io, getAdapter, pauseMs: 0 });
    expect(findOffer).not.toHaveBeenCalled();
    expect(writes).toHaveLength(1);
    expect(writes[0].touchIds).toEqual(['off-1']);
    expect(writes[0].updates).toEqual([]);
    expect(writes[0].inserts).toEqual([]);
  });

  test('carga el catálogo una sola vez con varias tiendas de listado', async () => {
    clearAdapters();
    const listCatalogReferences = jest.fn(async () => [{ id: 'item-1', reference: 'C4034' }]);
    registerAdapter({
      key: 'woo-a',
      async listProducts() {
        return [{
          sku: 'C4034',
          productUrl: 'https://a.example/p',
          price: 10,
          currency: 'EUR',
          inStock: true,
        }];
      },
      async findByReference() { return null; },
      async checkProduct() { return null; },
    });
    registerAdapter({
      key: 'woo-b',
      async listProducts() {
        return [{
          sku: 'C4034',
          productUrl: 'https://b.example/p',
          price: 11,
          currency: 'EUR',
          inStock: true,
        }];
      },
      async findByReference() { return null; },
      async checkProduct() { return null; },
    });
    const io = {
      listActiveShops: async () => ([
        { id: 'a', adapter_key: 'woo-a', currency: 'EUR', active: true },
        { id: 'b', adapter_key: 'woo-b', currency: 'EUR', active: true },
      ]),
      listCatalogReferences,
      listShopOffers: async () => [],
      findOffer: async () => null,
      insertOffer: async () => {},
      updateOffer: async () => {},
      setDiscoverCursor: async () => {},
    };

    await runShopOfferBatch({ io, getAdapter, pauseMs: 0, newShortCode: () => 'Ab3kX9p' });
    expect(listCatalogReferences).toHaveBeenCalledTimes(1);
  });
});

describe('tienda que solo se cruza con su marca', () => {
  const run = async (catalog) => {
    const inserts = [];
    const adapter = {
      key: 'src',
      ownBrand: { name: /\bSRC\b/i, prefix: /^SRC[\s.-]*/i },
      listProducts: async () => ['50002', '50007', '00408'].map((sku) => ({
        sku, productUrl: `https://src.example/${sku}`, price: 88, currency: 'EUR', inStock: true,
      })),
    };
    const summary = await runShopOfferBatch({
      io: {
        listActiveShops: async () => [{ id: 's', name: 'SRC', adapter_key: 'src', active: true }],
        listCatalogReferences: async () => catalog,
        listShopOffers: async () => [],
        insertOffer: async (row) => { inserts.push(row.catalog_item_id); },
        updateOffer: async () => {},
      },
      getAdapter: () => adapter,
    });
    return { inserts, summary };
  };

  test('no pone la oferta en un coche de otra marca con la misma referencia', async () => {
    const { inserts, summary } = await run([
      { id: 'ninco', reference: '50002', manufacturer: 'Ninco' },
      { id: 'sin-prefijo', reference: '50007', manufacturer: 'SRC' },
      { id: 'con-prefijo', reference: 'SRC-00408', manufacturer: 'SRC' },
    ]);
    expect(inserts).toEqual(['sin-prefijo', 'con-prefijo']);
    expect(summary.errors).toBe(0);
  });

  test('avisa si el catálogo no tiene la marca', async () => {
    const { inserts, summary } = await run([{ id: 'ninco', reference: '50002', manufacturer: 'Ninco' }]);
    expect(inserts).toEqual([]);
    expect(summary.error_details[0].reason).toBe('No hay fichas de la marca de esta tienda');
  });
});

describe('productos que no casan con ninguna ficha', () => {
  test('se avisan los coches, no los recambios, tanto en un listado como en un índice', async () => {
    const hits = [
      { sku: 'AV1000', name: 'Peugeot 205', productUrl: 'https://s.example/1' },
      { sku: 'AV2000', name: 'Alpine A110', productUrl: 'https://s.example/2' },
      { sku: 'AV3000', name: 'Chasis Alpine A110', productUrl: 'https://s.example/3' },
    ].map((hit) => ({ price: 60, currency: 'EUR', inStock: true, ...hit }));
    const adapters = {
      listado: { listProducts: async () => hits },
      indice: { listReferences: async () => hits, checkProduct: async () => hits[0] },
    };
    const unmatched = [];
    await runShopOfferBatch({
      io: {
        listActiveShops: async () => Object.keys(adapters).map((key) => ({ id: key, name: key, adapter_key: key, active: true })),
        listCatalogReferences: async () => [{ id: 'a', reference: 'AV1000', manufacturer: 'Avant Slot' }],
        listShopOffers: async () => [],
        listStockedOffers: async () => [],
        insertOffer: async () => {},
        updateOffer: async () => {},
      },
      getAdapter: (key) => adapters[key],
      onUnmatched: (shop, adapter, hit) => unmatched.push([shop.name, hit.sku]),
    });
    expect(unmatched).toEqual([['listado', 'AV2000'], ['indice', 'AV2000']]);
  });
});

describe('tiendas sin listado', () => {
  const now = new Date('2026-12-22T06:00:00.000Z');
  const catalog = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ id, reference: `REF${id}` }));
  const ids = (queue) => queue.map((row) => row.item.id);

  test('busca lo que está en stock en otra tienda, por turnos, y salta lo que ya tiene', () => {
    const base = {
      catalog,
      knownIds: new Set(['b']),
      stockedIds: new Set(['a', 'b', 'c', 'e']),
      recentIds: new Set(),
      now,
      limit: 2,
      blind: 0,
    };
    expect(ids(pickDiscoveries({ ...base, cursor: null }))).toEqual(['a', 'c']);
    expect(ids(pickDiscoveries({ ...base, cursor: 'c' }))).toEqual(['e', 'a']);
  });

  test('lo recién aparecido va primero y no mueve el turno', () => {
    const queue = pickDiscoveries({
      catalog,
      knownIds: new Set(),
      stockedIds: new Set(['a', 'c', 'e']),
      recentIds: new Set(['e']),
      cursor: null,
      now,
      limit: 3,
      blind: 1,
    });
    expect(queue.slice(0, 2)).toEqual([
      { item: catalog[4], movesCursor: false },
      { item: catalog[0], movesCursor: true },
    ]);
    expect(['b', 'd', 'f']).toContain(queue[2].item.id);
    expect(queue).toHaveLength(3);
  });

  test('revisa primero las que están en stock y reserva sitio para las agotadas', () => {
    const offer = (id, in_stock, day) => ({ id, in_stock, last_attempt_at: `2026-12-${day}T06:00:00Z` });
    const offers = [
      offer('s1', true, 20), offer('s2', true, 18), offer('s3', true, 19), offer('s4', true, 21),
      offer('o1', false, 15), offer('o2', false, 10),
    ];
    expect(pickRechecks(offers, 4).map((row) => row.id)).toEqual(['s2', 's3', 's1', 'o2']);
    const many = Array.from({ length: 600 }, (_, i) => offer(`s${i}`, true, 20));
    expect(pickRechecks(many, 40)).toHaveLength(200);
    const soldOut = Array.from({ length: 50 }, (_, i) => offer(`o${i}`, false, 20));
    const mixed = pickRechecks([...many, ...soldOut], 40);
    expect(mixed.filter((row) => row.in_stock)).toHaveLength(200);
    expect(mixed.filter((row) => !row.in_stock)).toHaveLength(10);
  });

  function searchIo(overrides = {}) {
    return {
      listActiveShops: async () => [{ id: 'b', name: 'B', adapter_key: 'search-b', active: true }],
      listStockedOffers: async () => catalog.map((item) => ({ catalog_item_id: item.id })),
      listCatalogReferences: async () => catalog,
      listShopOffers: async () => [],
      insertOffer: async () => {},
      updateOffer: async () => {},
      setDiscoverCursor: async () => {},
      ...overrides,
    };
  }

  test('corta al agotar el tiempo y el turno sigue donde se quedó', async () => {
    clearAdapters();
    let ms = 0;
    const cursors = [];
    registerAdapter({
      key: 'search-b',
      findByReference: async () => { ms += 1000; return null; },
      checkProduct: async () => null,
    });
    await runShopOfferBatch({
      io: searchIo({ setDiscoverCursor: async (_id, cursor) => { cursors.push(cursor); } }),
      getAdapter,
      now,
      shopBudgetMs: 3000,
      clock: () => ms,
    });
    clearAdapters();
    expect(cursors).toEqual(['c']);
  });

  test('una tienda caída se abandona tras cinco fallos y no mueve el turno', async () => {
    clearAdapters();
    const findByReference = jest.fn(async () => { throw new Error('timeout'); });
    const setDiscoverCursor = jest.fn();
    registerAdapter({ key: 'search-b', findByReference, checkProduct: async () => null });
    const summary = await runShopOfferBatch({ io: searchIo({ setDiscoverCursor }), getAdapter, now });
    clearAdapters();
    expect(findByReference).toHaveBeenCalledTimes(5);
    expect(summary.errors).toBe(5);
    expect(setDiscoverCursor).not.toHaveBeenCalled();
  });
});

describe('listado con confirmMissing', () => {
  test('una oferta que falta en el listado se comprueba en su ficha antes de retirarla', async () => {
    clearAdapters();
    registerAdapter({
      key: 'parcial',
      confirmMissing: true,
      listProducts: async () => [{ sku: 'REF1', productUrl: 'https://p.example/1', price: 10, inStock: true }],
      findByReference: async () => null,
      checkProduct: async (url) => {
        if (url.endsWith('/2')) return { productUrl: url, price: 20, currency: 'EUR', inStock: true };
        if (url.endsWith('/3')) return null;
        throw new Error('timeout');
      },
    });
    const offer = (n) => ({
      id: `o${n}`, catalog_item_id: `i${n}`, product_url: `https://p.example/${n}`, in_stock: true,
    });
    const updates = {};
    const summary = await runShopOfferBatch({
      io: {
        listActiveShops: async () => [{ id: 'p', name: 'P', adapter_key: 'parcial', active: true }],
        listCatalogReferences: async () => [{ id: 'i1', reference: 'REF1' }],
        listShopOffers: async () => [offer(1), offer(2), offer(3), offer(4)],
        insertOffer: async () => {},
        updateOffer: async (id, patch) => { updates[id] = patch; },
      },
      getAdapter,
    });
    clearAdapters();
    expect(updates.o2).toMatchObject({ in_stock: true, price: 20 });
    expect(updates.o3).toMatchObject({ in_stock: false });
    expect(updates.o4.in_stock).toBeUndefined();
    expect(summary.withdrawn).toHaveLength(1);
  });
});

describe('tienda con índice sin stock', () => {
  function setup(listReferences) {
    clearAdapters();
    const calls = { check: [], find: [] };
    registerAdapter({
      key: 'indice',
      listReferences,
      findByReference: async ({ reference }) => { calls.find.push(reference); return null; },
      checkProduct: async (url) => {
        calls.check.push(url);
        return { productUrl: url, price: 30, currency: 'EUR', inStock: !url.endsWith('/agotado') };
      },
    });
    const inserts = [];
    const io = {
      listActiveShops: async () => [{ id: 's', name: 'S', adapter_key: 'indice', active: true }],
      listStockedOffers: async () => [],
      listCatalogReferences: async () => [
        { id: 'i1', reference: 'REF1' }, { id: 'i2', reference: 'REF2' },
        { id: 'i3', reference: 'OTRA', ean: '5063129022013' }, { id: 'i4', reference: 'NOLAVENDE' },
      ],
      listShopOffers: async () => [],
      insertOffer: async (row) => { inserts.push(row); },
      updateOffer: async () => {},
      setDiscoverCursor: async () => {},
    };
    return { calls, inserts, io };
  }

  afterEach(() => clearAdapters());

  test('abre la ficha solo de los coches del catálogo que la tienda vende', async () => {
    const { calls, inserts, io } = setup(async () => [
      { sku: 'REF 1', productUrl: 'https://s.example/1' },
      { sku: 'REF2', productUrl: 'https://s.example/agotado' },
      { sku: 'X-9', gtin: '5063129022013', productUrl: 'https://s.example/3' },
      { sku: 'DESCONOCIDA', productUrl: 'https://s.example/4' },
    ]);
    const summary = await runShopOfferBatch({ io, getAdapter });
    expect(calls.find).toEqual([]);
    expect(calls.check).toHaveLength(3);
    expect(inserts.map((row) => [row.catalog_item_id, row.in_stock])).toEqual([['i1', true], ['i2', false], ['i3', true]]);
    expect(summary.discovered).toBe(2);
  });

  test('si el índice falla, busca por referencia', async () => {
    const { calls, io } = setup(async () => { throw new Error('timeout'); });
    const summary = await runShopOfferBatch({ io, getAdapter });
    expect(calls.find.length).toBeGreaterThan(0);
    expect(summary.errors).toBe(1);
    expect(summary.error_details).toEqual([expect.objectContaining({ shop: 'S', reason: 'timeout' })]);
    expect(buildShopOfferReport({ summary }).text).toContain('S: Listado de referencias');
    expect(buildShopOfferReport({ summary }).html).toContain('Errores (1)');
    expect(publicShopOfferResult(summary, { ok: true }).error_details).toHaveLength(1);
  });
});

describe('offerFieldsChanged', () => {
  test('ignora last_checked_at y detecta precio o stock', () => {
    const existing = {
      product_url: 'https://shop.example/p',
      price: 10,
      previous_price: 12,
      currency: 'EUR',
      in_stock: true,
    };
    expect(offerFieldsChanged(existing, {
      ...existing,
      last_checked_at: '2026-12-09T06:00:00.000Z',
    })).toBe(false);
    expect(offerFieldsChanged(existing, { ...existing, price: 9 })).toBe(true);
    expect(offerFieldsChanged(existing, { ...existing, in_stock: false })).toBe(true);
  });
});

describe('runShopOfferLookup', () => {
  beforeEach(() => {
    clearAdapters();
  });

  afterEach(() => clearAdapters());

  test('un coche descatalogado no se busca en las tiendas', async () => {
    const io = {
      findCatalogItemByReference: async () => ({
        id: 'item-1',
        reference: 'C4545',
        ean: null,
        brand: null,
        discontinued: true,
      }),
      listActiveShops: async () => {
        throw new Error('no debería listar tiendas');
      },
    };

    const summary = await runShopOfferLookup({
      io,
      getAdapter,
      reference: 'C4545',
    });

    expect(summary).toMatchObject({
      found: true,
      discontinued: true,
      shops: 0,
      matched: 0,
    });
  });

  test('omite Slotmania si no hay Chrome y no lo cuenta como error', async () => {
    const findByReference = jest.fn(async () => {
      throw new Error('Slotmania pide Chrome para pasar Cloudflare');
    });
    registerAdapter({
      key: 'slotmania',
      requiresChrome: true,
      findByReference,
      checkProduct: async () => null,
    });
    const io = {
      findCatalogItemByReference: async () => ({
        id: 'item-1',
        reference: 'C4555',
        ean: null,
        brand: null,
        discontinued: false,
      }),
      listActiveShops: async () => ([{
        id: 'shop-slotmania',
        name: 'Slotmania',
        adapter_key: 'slotmania',
        active: true,
      }]),
    };

    const summary = await runShopOfferLookup({
      io,
      getAdapter,
      reference: 'C4555',
      chromeAvailable: () => false,
    });

    expect(findByReference).not.toHaveBeenCalled();
    expect(summary).toMatchObject({
      found: true,
      shops: 0,
      skipped_shops: 1,
      errors: 0,
      matched: 0,
    });
  });
});

describe('fetchShopPage', () => {
  test('404 es ausencia y el user-agent es el del catálogo', async () => {
    const fetchImpl = jest.fn()
      .mockResolvedValueOnce({ status: 404, ok: false, text: async () => '' })
      .mockResolvedValueOnce({ status: 200, ok: true, text: async () => '<html>ok</html>' });

    await expect(fetchShopPage('https://shop.example/missing', { fetchImpl })).resolves.toBeNull();
    await expect(fetchShopPage('https://shop.example/p', { fetchImpl })).resolves.toBe('<html>ok</html>');
    expect(fetchImpl.mock.calls[0][1].headers['user-agent']).toBe(SHOP_USER_AGENT);
  });

  test('un 500 que no se pasa es un fallo, no un sin stock', async () => {
    const fetchImpl = jest.fn().mockResolvedValue({ status: 500, ok: false, text: async () => '' });
    const sleep = jest.fn(async () => {});
    await expect(fetchShopPage('https://shop.example/p', { fetchImpl, sleep })).rejects.toThrow('HTTP 500');
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls).toEqual([[3000], [10000]]);
  });

  test('una página que tarda demasiado se vuelve a pedir tras una pausa', async () => {
    const fetchImpl = jest.fn()
      .mockImplementationOnce((_url, { signal }) => new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason));
      }))
      .mockResolvedValueOnce({ status: 200, ok: true, text: async () => '[]' });
    const sleep = jest.fn(async () => {});
    await expect(fetchShopPage('https://shop.example/p', { fetchImpl, sleep, timeoutMs: 20 })).resolves.toBe('[]');
    expect(sleep.mock.calls).toEqual([[3000]]);
  });

  test('si nunca responde, el error dice que la tienda no ha respondido', async () => {
    const fetchImpl = jest.fn((_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason));
    }));
    await expect(fetchShopPage('https://shop.example/p', { fetchImpl, retryDelaysMs: [], timeoutMs: 1000 }))
      .rejects.toThrow('La tienda no ha respondido en 1 s');
  });

  test.each([403, 429])('con un %i no se insiste', async (status) => {
    const fetchImpl = jest.fn().mockResolvedValue({ status, ok: false, text: async () => '' });
    const curlImpl = jest.fn().mockResolvedValue({ status, body: '' });
    const sleep = jest.fn(async () => {});
    await expect(fetchShopPage('https://shop.example/p', { fetchImpl, curlImpl, sleep })).rejects.toThrow(`HTTP ${status}`);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  test('un 403 de Node se reintenta con curl', async () => {
    const fetchImpl = jest.fn().mockResolvedValue({ status: 403, ok: false, text: async () => 'blocked' });
    const curlImpl = jest.fn().mockResolvedValue({ status: 200, body: '<html>curl</html>' });
    await expect(fetchShopPage('https://shop.example/p', { fetchImpl, curlImpl })).resolves.toBe('<html>curl</html>');
    expect(curlImpl).toHaveBeenCalledWith('https://shop.example/p', 12000);
  });
});
