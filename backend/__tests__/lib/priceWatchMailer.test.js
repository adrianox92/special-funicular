const { sendPriceWatchEmails, buildPriceWatchEmail } = require('../../lib/priceWatchMailer');
const { encodeNoticeToken, decodeNoticeToken } = require('../../lib/noticeToken');

const NOW = new Date('2026-12-31T10:00:00Z');
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** Supabase mínimo en memoria: solo los filtros que usa el envío. */
function fakeAdmin(tables, users) {
  return {
    auth: { admin: { getUserById: async (uid) => ({ data: { user: users[uid] || null }, error: null }) } },
    from(table) {
      const filters = [];
      let patch = null;
      const builder = {
        select: () => builder,
        order: () => builder,
        range: () => builder,
        update: (value) => { patch = value; return builder; },
        in: (col, values) => { filters.push((r) => values.includes(r[col])); return builder; },
        is: (col, value) => { filters.push((r) => (r[col] ?? null) === value); return builder; },
        not: (col) => { filters.push((r) => r[col] != null); return builder; },
        then: (resolve) => {
          const rows = tables[table].filter((r) => filters.every((f) => f(r)));
          if (patch) rows.forEach((r) => Object.assign(r, patch));
          resolve({ data: rows.map((r) => ({ ...r })), error: null });
        },
      };
      return builder;
    },
  };
}

function offer(n, price, extra = {}) {
  return {
    id: id(n), price, currency: 'EUR', in_stock: true, short_code: `Code${n}`, last_checked_at: NOW.toISOString(),
    catalog_shops: { name: `Tienda ${n}`, active: true },
    slot_catalog_items: { reference: 'R1', model_name: 'Ford <GT40>', manufacturer_id: id(900), image_url: null },
    ...extra,
  };
}

function setup({ offers, metadata = {} }) {
  const tables = {
    catalog_price_watches: [{ id: id(1), max_price: 60, currency: 'EUR' }],
    catalog_shop_offers: offers,
    slot_catalog_brands: [{ id: id(900), name: 'Marca' }],
    catalog_price_watch_notices: offers.map((o, i) => ({
      id: id(500 + i), user_id: 'u1', watch_id: id(1), offer_id: o.id, emailed_at: null,
    })),
  };
  const admin = fakeAdmin(tables, { u1: { id: 'u1', email: 'a@b.es', user_metadata: { full_name: 'Ana', ...metadata } } });
  return { tables, admin };
}

describe('sendPriceWatchEmails', () => {
  const env = { ...process.env };
  beforeEach(() => {
    process.env.RESEND_API_KEY = 'k';
    process.env.FRONTEND_URL = 'https://www.slotdatabase.es';
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => { process.env = { ...env }; jest.restoreAllMocks(); });

  test('un correo con las tiendas que cumplen, de más barata a más cara, y no se repite', async () => {
    const { admin, tables } = setup({
      offers: [offer(10, 59.95), offer(11, 54.9), offer(12, 40, { in_stock: false }), offer(13, 70)],
    });
    const fetchImpl = jest.fn(async () => ({ ok: true }));
    const run = () => sendPriceWatchEmails(admin, { now: NOW, fetchImpl, pauseMs: 0 });

    expect(await run()).toEqual({ sent: 1, muted: 0, errors: 0 });
    const mail = JSON.parse(fetchImpl.mock.calls[0][1].body);
    expect(mail.to).toEqual(['a@b.es']);
    expect(mail.subject).toMatch(/^Ford <GT40>: en 2 tiendas desde 54,90\s€$/);
    expect(mail.html).toContain('Ford &lt;GT40&gt;');
    expect(mail.html.indexOf('Tienda 11')).toBeLessThan(mail.html.indexOf('Tienda 10'));
    expect(mail.html).toContain(`https://www.slotdatabase.es/go/Code11?u=${encodeNoticeToken(id(501))}`);
    expect(mail.html).not.toMatch(/Tienda 1[23]/);
    // Los que no cumplen siguen pendientes por si vuelven a cumplir.
    expect(tables.catalog_price_watch_notices.map((n) => Boolean(n.emailed_at))).toEqual([true, true, false, false]);

    await run();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  test('si Resend falla, el aviso queda pendiente', async () => {
    const { admin, tables } = setup({ offers: [offer(10, 50)] });
    const fetchImpl = async () => ({ ok: false, status: 500, text: async () => 'x' });
    expect(await sendPriceWatchEmails(admin, { now: NOW, fetchImpl, pauseMs: 0 })).toMatchObject({ sent: 0, errors: 1 });
    expect(tables.catalog_price_watch_notices[0].emailed_at).toBeNull();
  });

  test('con el email desactivado no envía ni acumula avisos', async () => {
    const { admin, tables } = setup({ offers: [offer(10, 50)], metadata: { price_watch_email_enabled: false } });
    const fetchImpl = jest.fn();
    expect(await sendPriceWatchEmails(admin, { now: NOW, fetchImpl, pauseMs: 0 })).toEqual({ sent: 0, muted: 1, errors: 0 });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(tables.catalog_price_watch_notices[0].emailed_at).toBeTruthy();
  });

  test.each(['es', 'en', 'de', 'it'])('textos completos en %s', (locale) => {
    const shop = { name: 'S', price: 1, url: 'https://x' };
    const car = { name: 'C', imageUrl: 'i', maxPrice: 2, currency: 'EUR', shops: [shop, shop] };
    for (const cars of [[car], [car, car], [{ ...car, shops: [shop] }]]) {
      const mail = buildPriceWatchEmail({ locale, cars, unsubscribeUrl: 'https://y' });
      expect(`${mail.subject}${mail.html}${mail.text}`).not.toMatch(/undefined|\{\{/);
    }
  });
});

test('el código del enlace vuelve al id del aviso y rechaza otros formatos', () => {
  expect(decodeNoticeToken(encodeNoticeToken(id(7)))).toBe(id(7));
  expect(decodeNoticeToken('corto')).toBeNull();
  expect(decodeNoticeToken(['a'])).toBeNull();
});
