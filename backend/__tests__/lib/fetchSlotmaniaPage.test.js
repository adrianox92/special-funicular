const {
  isSlotmaniaUrl,
  isCloudflareChallenge,
  fetchSlotmaniaPage,
  resetSlotmaniaSession,
} = require('../../lib/shopAdapters/fetchSlotmaniaPage');
const { fetchShopPage } = require('../../lib/shopAdapters/fetchShopPage');

describe('fetchSlotmaniaPage', () => {
  beforeEach(() => {
    resetSlotmaniaSession();
  });

  test('reconoce el host y el desafío de Cloudflare', () => {
    expect(isSlotmaniaUrl('https://slotmania.es/es/168-coches')).toBe(true);
    expect(isSlotmaniaUrl('https://www.slotmania.es/es/')).toBe(true);
    expect(isSlotmaniaUrl('https://trofeslot.com/')).toBe(false);
    expect(isCloudflareChallenge(403, 'blocked')).toBe(true);
    expect(isCloudflareChallenge(200, '<html>product-miniature</html>')).toBe(false);
    expect(isCloudflareChallenge(200, '<title>Un momento…</title>')).toBe(true);
  });

  test('tras Chrome reutiliza la cookie y no vuelve a abrir el navegador', async () => {
    const browserImpl = jest.fn(async () => ({
      status: 200,
      body: '<html>product-miniature SC6455</html>',
      cookie: 'cf_clearance=ok',
      userAgent: 'Mozilla/5.0 Chrome/131.0.0.0',
    }));
    const fetchImpl = jest.fn()
      .mockResolvedValueOnce({
        status: 200,
        text: async () => '<html>product-miniature SC6455</html>',
      })
      .mockResolvedValueOnce({
        status: 200,
        text: async () => '<html>product-miniature page 2</html>',
      });

    await expect(fetchSlotmaniaPage('https://slotmania.es/es/168-coches', {
      fetchImpl,
      browserImpl,
    })).resolves.toContain('SC6455');

    await expect(fetchSlotmaniaPage('https://slotmania.es/es/168-coches?page=2', {
      fetchImpl,
      browserImpl,
    })).resolves.toContain('page 2');

    expect(browserImpl).toHaveBeenCalledTimes(1);
  });

  test('un 404 de la ficha sigue siendo ausencia', async () => {
    const browserImpl = jest.fn(async () => ({ status: 404, body: 'missing' }));
    await expect(fetchSlotmaniaPage('https://slotmania.es/es/coches/gone.html', {
      fetchImpl: jest.fn(),
      browserImpl,
    })).resolves.toBeNull();
  });

  test('fetchShopPage desvía Slotmania y deja el resto igual', async () => {
    const fetchImpl = jest.fn().mockResolvedValue({
      status: 200,
      ok: true,
      text: async () => '<html>ok</html>',
    });
    await expect(fetchShopPage('https://shop.example/p', { fetchImpl })).resolves.toBe('<html>ok</html>');

    const browserImpl = jest.fn(async () => ({
      status: 200,
      body: '<html>slotmania listing</html>',
      cookie: 'cf_clearance=ok',
    }));
    const slotmaniaFetch = jest.fn().mockResolvedValue({
      status: 200,
      text: async () => '<html>slotmania listing</html>',
    });
    await expect(fetchShopPage('https://slotmania.es/es/168-coches', {
      fetchImpl: slotmaniaFetch,
      browserImpl,
    })).resolves.toContain('slotmania listing');
    expect(browserImpl).toHaveBeenCalledTimes(1);
  });
});
