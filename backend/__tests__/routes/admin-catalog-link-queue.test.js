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
const sharp = require('sharp');
const app = require('../../server');
const { mockSupabase } = require('../mocks/supabase');
const { resetQueueCache } = require('../../lib/catalogLinkQueue');

const ADMIN_EMAIL = 'admin@example.com';
const ITEM_ID = '11111111-1111-4111-8111-111111111111';
const V1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const V2 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
const V3 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3';

let tables;

/** Tabla en memoria con lo justo de PostgREST: eq, in, is, order, range y update. */
function fakeFrom(name) {
  const filters = [];
  let patch = null;
  let range = null;
  const run = () => {
    let rows = (tables[name] || []).filter((row) => filters.every((f) => f(row)));
    if (patch) rows.forEach((row) => Object.assign(row, patch));
    if (range) rows = rows.slice(range[0], range[1] + 1);
    return rows.map((row) => ({ ...row }));
  };
  const builder = {
    select: () => builder,
    order: () => builder,
    eq: (col, v) => { filters.push((r) => r[col] === v); return builder; },
    is: (col, v) => { filters.push((r) => (r[col] ?? null) === v); return builder; },
    in: (col, list) => { filters.push((r) => list.includes(r[col])); return builder; },
    limit: (n) => { range = [0, n - 1]; return builder; },
    range: (a, b) => { range = [a, b]; return builder; },
    update: (p) => { patch = p; return builder; },
    maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
    then: (ok, ko) => Promise.resolve({ data: run(), error: null }).then(ok, ko),
  };
  return builder;
}

const get = (path) => request(app).get(`/api/admin${path}`).set('Authorization', 'Bearer t');
const post = (path, body) => request(app).post(`/api/admin${path}`).set('Authorization', 'Bearer t').send(body);

describe('cola de asignación al catálogo', () => {
  const previousAdmins = process.env.LICENSE_ADMIN_EMAILS;

  beforeEach(() => {
    resetQueueCache();
    process.env.LICENSE_ADMIN_EMAILS = ADMIN_EMAIL;
    mockSupabase.auth.getUser.mockResolvedValue({
      data: { user: { id: 'admin-id', email: ADMIN_EMAIL } },
      error: null,
    });
    tables = {
      slot_catalog_items_with_ratings: [
        { id: ITEM_ID, reference: '50615', manufacturer: 'Ninco', manufacturer_id: 'b', model_name: 'Porsche 911 GT3 Repsol' },
      ],
      slot_catalog_items: [{ id: ITEM_ID, spec_scale: '1/32', spec_motor: 'NC-5' }],
      slot_catalog_item_aliases: [],
      slot_catalog_brands: [{ id: 'b', reference_prefix: null }],
      vehicles: [
        { id: V1, user_id: 'u1', manufacturer: 'Ninco', model: 'Porsche 911 GT3 Repsol', reference: null, spec_motor: 'Propio' },
        { id: V2, user_id: 'u2', manufacturer: 'Ninco', model: 'Porsche', reference: '50615' },
        { id: V3, user_id: 'u2', manufacturer: 'Otra', model: 'Tractor', reference: '' },
        { id: 'ya', user_id: 'u2', manufacturer: 'Ninco', model: 'Porsche', reference: '50615', catalog_item_id: 'x' },
      ],
    };
    mockSupabase.from.mockImplementation(fakeFrom);
  });

  afterAll(() => {
    if (previousAdmins === undefined) delete process.env.LICENSE_ADMIN_EMAILS;
    else process.env.LICENSE_ADMIN_EMAILS = previousAdmins;
  });

  test('403 si no es administrador', async () => {
    mockSupabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'o', email: 'o@example.com' } }, error: null });
    expect((await get('/catalog-link-queue')).status).toBe(403);
    expect((await get('/catalog-link-queue/search?q=ninco')).status).toBe(403);
    expect((await post('/catalog-link-queue/link', { links: [] })).status).toBe(403);
    expect((await post('/catalog-link-queue/photo-thumb', {})).status).toBe(403);
  });

  test('crea la miniatura solo de fotos que están en el garaje', async () => {
    const url = `https://abcd.supabase.co/storage/v1/object/public/vehicle-images/vehicles/${V1}/1-left.webp`;
    tables.vehicle_images = [{ vehicle_id: V1, image_url: url }];
    const png = await sharp({ create: { width: 900, height: 600, channels: 3, background: 'red' } }).png().toBuffer();
    const upload = jest.fn(async () => ({ error: null }));
    const download = jest.fn(async () => ({ data: new Blob([png], { type: 'image/png' }), error: null }));
    const previousStorage = mockSupabase.storage;
    mockSupabase.storage = { from: () => ({ upload, download, getPublicUrl: () => ({ data: { publicUrl: 'x' } }) }) };
    try {
      const path = '/catalog-link-queue/photo-thumb';
      expect((await post(path, { vehicle_id: V1 })).status).toBe(400);
      expect((await post(path, { vehicle_id: V2, url })).status).toBe(404);
      expect(download).not.toHaveBeenCalled();

      const both = await Promise.all([post(path, { vehicle_id: V1, url }), post(path, { vehicle_id: V1, url })]);
      expect(both.map((r) => r.status)).toEqual([200, 200]);
      expect(upload.mock.calls[0][0]).toBe(`vehicles/${V1}/1-left-thumb.webp`);
      expect((await sharp(upload.mock.calls[0][1]).metadata()).width).toBe(400);

      download.mockResolvedValue({ data: null, error: { message: 'no' } });
      expect((await post(path, { vehicle_id: V1, url })).status).toBe(404);
    } finally {
      mockSupabase.storage = previousStorage;
    }
  });

  test('lista también los vehículos sin referencia, con su propuesta', async () => {
    const { status, body } = await get('/catalog-link-queue');
    expect(status).toBe(200);
    expect(body.counts).toEqual({ all: 3, high: 2, review: 0, none: 1, missing: 0 });
    expect(body.vehicles_pending).toBe(3);

    const noRef = await get('/catalog-link-queue?missing_reference=true&confidence=high');
    expect(noRef.body.rows).toHaveLength(1);
    expect(noRef.body.rows[0]).toMatchObject({ reference: null, vehicle_ids: [V1], vehicle_count: 1 });
    expect(noRef.body.rows[0].candidates[0].id).toBe(ITEM_ID);
  });

  test('enlaza, rellena solo lo vacío y saca el grupo de la cola', async () => {
    await get('/catalog-link-queue');
    const { status, body } = await post('/catalog-link-queue/link', {
      links: [{ vehicle_ids: [V1, V2], catalog_item_id: ITEM_ID }],
    });
    expect(status).toBe(200);
    expect(body).toEqual({ updated_count: 2, failed_count: 0 });
    expect(tables.vehicles[0]).toMatchObject({ catalog_item_id: ITEM_ID, spec_scale: '1/32', spec_motor: 'Propio', reference: null });
    expect(tables.vehicles[1]).toMatchObject({ catalog_item_id: ITEM_ID, spec_motor: 'NC-5' });
    expect((await get('/catalog-link-queue')).body.counts.all).toBe(1);
  });

  test('si se enlaza solo parte del grupo, el resto sigue pendiente y deja de ser seguro', async () => {
    const V4 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4';
    tables.vehicles.push({ id: V4, user_id: 'u3', manufacturer: 'Ninco', model: 'Porsche', reference: '50615' });
    const find = async () => (await get('/catalog-link-queue')).body.rows.find((r) => r.reference === '50615');
    expect(await find()).toMatchObject({ vehicle_ids: [V2, V4], user_count: 2, confidence: 'high' });
    await post('/catalog-link-queue/link', { links: [{ vehicle_ids: [V2], catalog_item_id: ITEM_ID }] });
    expect(await find()).toMatchObject({
      vehicle_ids: [V4], vehicles: [{ id: V4 }], vehicle_count: 1, user_count: 1, confidence: 'review',
    });
  });

  test('no pisa un vehículo que ya se enlazó entretanto', async () => {
    tables.vehicles[0].catalog_item_id = 'otra';
    const { body } = await post('/catalog-link-queue/link', { links: [{ vehicle_ids: [V1], catalog_item_id: ITEM_ID }] });
    expect(body.updated_count).toBe(0);
    expect(tables.vehicles[0].catalog_item_id).toBe('otra');
  });

  test('valida el cuerpo y la ficha', async () => {
    expect((await post('/catalog-link-queue/link', { links: [] })).status).toBe(400);
    expect((await post('/catalog-link-queue/link', { links: [{ vehicle_ids: ['x'], catalog_item_id: ITEM_ID }] })).status).toBe(400);
    expect((await post('/catalog-link-queue/link', { links: [{ vehicle_ids: [V1], catalog_item_id: V3 }] })).status).toBe(404);
  });

  test('missing: referencias que parecen reales y no están en el catálogo', async () => {
    tables.vehicles.push(
      { id: 'n1', user_id: 'u1', manufacturer: 'Ninco', model: 'Seat Ibiza', reference: '50777' },
      { id: 'n2', user_id: 'u2', manufacturer: 'Ninco', model: 'Seat Ibiza Cup', reference: '50777' },
      { id: 'n3', user_id: 'u2', manufacturer: 'Ninco', model: 'Seat León', reference: '2014' },
    );
    const { body } = await get('/catalog-link-queue?confidence=missing');
    expect(body.counts.missing).toBe(1);
    expect(body.rows).toHaveLength(1);
    expect(body.rows[0]).toMatchObject({
      reference: '50777',
      vehicle_ids: ['n1', 'n2'],
      missing_in_catalog: { manufacturer_id: 'b', reasons: ['several_users'] },
    });
  });

  test('añade las fotos del garaje, con la mejor vista primero, y la de la ficha', async () => {
    tables.slot_catalog_items[0].image_url = 'https://img/ficha.webp';
    tables.vehicle_images = [
      { vehicle_id: V1, image_url: 'https://img/chasis.webp', view_type: 'chassis' },
      { vehicle_id: V1, image_url: 'https://img/34.webp', view_type: 'three_quarters' },
      { vehicle_id: 'ya', image_url: 'https://img/otro.webp', view_type: 'left' },
    ];
    const { body } = await get('/catalog-link-queue');
    const byId = (id) => body.rows.find((r) => r.vehicle_ids.includes(id));
    expect(byId(V1).photos).toEqual([
      { url: 'https://img/34.webp', view_type: 'three_quarters', vehicle_id: V1 },
      { url: 'https://img/chasis.webp', view_type: 'chassis', vehicle_id: V1 },
    ]);
    expect(byId(V1).candidates[0].image_url).toBe('https://img/ficha.webp');
    expect(byId(V3).photos).toEqual([]);
    const search = await get('/catalog-link-queue/search?q=repsol');
    expect(search.body.items[0].image_url).toBe('https://img/ficha.webp');
  });

  test('si fallan las fotos, el listado sale igual', async () => {
    mockSupabase.from.mockImplementation((name) => {
      if (name === 'vehicle_images') throw new Error('sin fotos');
      return fakeFrom(name);
    });
    const { status, body } = await get('/catalog-link-queue');
    expect(status).toBe(200);
    expect(body.counts.all).toBe(3);
    expect(body.rows[0].photos).toEqual([]);
  });

  test('busca fichas a mano', async () => {
    const { body } = await get('/catalog-link-queue/search?q=repsol');
    expect(body.items.map((i) => i.id)).toEqual([ITEM_ID]);
  });
});
