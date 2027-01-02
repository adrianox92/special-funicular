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

jest.mock('../../lib/catalogImageStorage', () => ({
  CATALOG_IMAGES_BUCKET: 'catalog-images',
  uploadCatalogImageBuffer: jest.fn(),
  uploadBrandLogoBuffer: jest.fn(),
  catalogStoragePathFromPublicUrl: jest.fn(),
  removeCatalogObjectByPublicUrl: jest.fn().mockResolvedValue({ error: null }),
}));

const request = require('supertest');
const app = require('../../server');
const { mockSupabase } = require('../mocks/supabase');
const { resetAuthUserCache } = require('../../lib/resolveAuthUser');

const ADMIN_EMAIL = 'admin@example.com';
const ITEM_ID = '11111111-1111-4111-8111-111111111111';
const REQ_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const MFG_ID = '22222222-2222-4222-8222-222222222222';

const ITEM = {
  id: ITEM_ID,
  manufacturer_id: MFG_ID,
  model_name: 'Peugeot 207 S2000',
  vehicle_type: 'Rally',
  traction: '4x4',
  motor_position: null,
  commercial_release_year: 2008,
  discontinued: false,
  upcoming_release: false,
  dorsal: null,
  limited_edition: false,
  limited_edition_total: null,
  real_race_results_url: null,
  real_race_photos_url: null,
  image_url: null,
  spec_body: 'Plástico',
  spec_motor: null,
  spec_pinion_gear: null,
  spec_system: 'analog',
  spec_color: null,
};

const PATCH = {
  manufacturer_id: MFG_ID,
  model_name: ITEM.model_name,
  spec_body: 'Plastico',
  spec_motor: 'NC2 red',
  spec_pinion_gear: '9/27',
  spec_system: 'digital',
};

const PENDING = {
  id: REQ_ID,
  catalog_item_id: ITEM_ID,
  status: 'pending',
  proposed_patch: PATCH,
  submitted_by: 'user-1',
};

function thenable(result, onUpdate) {
  const builder = {
    select: jest.fn(() => builder),
    eq: jest.fn(() => builder),
    in: jest.fn(() => builder),
    order: jest.fn(() => builder),
    limit: jest.fn(() => builder),
    update: jest.fn((payload) => {
      if (onUpdate) onUpdate(payload);
      builder.updatePayload = payload;
      return builder;
    }),
    maybeSingle: jest.fn().mockResolvedValue(result),
    single: jest.fn().mockResolvedValue(result),
    then(onFulfilled, onRejected) {
      return Promise.resolve(result).then(onFulfilled, onRejected);
    },
  };
  return builder;
}

describe('POST /api/catalog/change-requests/:id/approve — campos parciales', () => {
  const previousAdmins = process.env.LICENSE_ADMIN_EMAILS;
  let itemUpdate;
  let requestUpdate;

  beforeEach(() => {
    jest.clearAllMocks();
    resetAuthUserCache();
    process.env.LICENSE_ADMIN_EMAILS = ADMIN_EMAIL;
    itemUpdate = null;
    requestUpdate = null;
    mockSupabase.auth.getUser.mockResolvedValue({
      data: { user: { id: 'admin-id', email: ADMIN_EMAIL } },
      error: null,
    });
    mockSupabase.from.mockImplementation((table) => {
      if (table === 'slot_catalog_change_requests') {
        return thenable({ data: PENDING, error: null }, (payload) => {
          requestUpdate = payload;
        });
      }
      if (table === 'slot_catalog_items') {
        return thenable({ data: ITEM, error: null }, (payload) => {
          itemUpdate = payload;
        });
      }
      return thenable({ data: null, error: null });
    });
  });

  afterAll(() => {
    if (previousAdmins === undefined) delete process.env.LICENSE_ADMIN_EMAILS;
    else process.env.LICENSE_ADMIN_EMAILS = previousAdmins;
  });

  test('sin fields aplica toda la propuesta y marca approved', async () => {
    const response = await request(app)
      .post(`/api/catalog/change-requests/${REQ_ID}/approve`)
      .set('Authorization', 'Bearer test-token')
      .send({});

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('approved');
    expect(itemUpdate).toEqual(
      expect.objectContaining({
        spec_motor: 'NC2 red',
        spec_pinion_gear: '9/27',
        spec_body: 'Plastico',
        spec_system: 'digital',
      }),
    );
    expect(requestUpdate).toEqual(
      expect.objectContaining({
        status: 'approved',
        applied_fields: expect.arrayContaining(['spec_motor', 'spec_pinion_gear', 'spec_body', 'spec_system']),
        rejected_fields: [],
      }),
    );
  });

  test('fields subset solo escribe esos campos y marca partially_approved', async () => {
    const response = await request(app)
      .post(`/api/catalog/change-requests/${REQ_ID}/approve`)
      .set('Authorization', 'Bearer test-token')
      .send({ fields: ['spec_motor', 'spec_pinion_gear'] });

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('partially_approved');
    expect(response.body.applied_fields).toEqual(['spec_motor', 'spec_pinion_gear']);
    expect(response.body.rejected_fields).toEqual(expect.arrayContaining(['spec_body', 'spec_system']));
    expect(itemUpdate).toEqual(
      expect.objectContaining({
        spec_motor: 'NC2 red',
        spec_pinion_gear: '9/27',
      }),
    );
    expect(itemUpdate).not.toHaveProperty('spec_body');
    expect(itemUpdate).not.toHaveProperty('spec_system');
    expect(itemUpdate).not.toHaveProperty('model_name');
    expect(requestUpdate.status).toBe('partially_approved');
    expect(requestUpdate.applied_fields).toEqual(['spec_motor', 'spec_pinion_gear']);
  });

  test('rechaza nombres que no están en la propuesta y no escribe el ítem', async () => {
    const response = await request(app)
      .post(`/api/catalog/change-requests/${REQ_ID}/approve`)
      .set('Authorization', 'Bearer test-token')
      .send({ fields: ['spec_motor', 'admin_notes'] });

    expect(response.status).toBe(400);
    expect(response.body.error).toMatch(/admin_notes/);
    expect(itemUpdate).toBeNull();
    expect(requestUpdate).toBeNull();
  });

  describe('autor de la foto', () => {
    const PHOTO = 'https://x.supabase.co/storage/v1/object/public/catalog-images/nueva.webp';
    let credits;

    const withPhoto = (row, creditError = null) => {
      credits = [];
      mockSupabase.from.mockImplementation((table) => {
        if (table === 'slot_catalog_change_requests') {
          const data = { ...PENDING, proposed_patch: { ...PATCH, image_url: PHOTO }, ...row };
          return thenable({ data, error: null }, (payload) => {
            requestUpdate = payload;
          });
        }
        if (table === 'slot_catalog_items') return thenable({ data: ITEM, error: null });
        if (table === 'slot_catalog_image_credits') {
          return {
            upsert: jest.fn((payload) => {
              credits.push(payload);
              return Promise.resolve({ error: creditError });
            }),
          };
        }
        return thenable({ data: null, error: null });
      });
    };
    const approve = (body) =>
      request(app)
        .post(`/api/catalog/change-requests/${REQ_ID}/approve`)
        .set('Authorization', 'Bearer test-token')
        .send(body);

    test('guarda el nombre que indicó el usuario, ligado a esa foto', async () => {
      withPhoto({ image_credit_name: 'Ana Slot' });
      expect((await approve({ fields: ['image_url'] })).status).toBe(200);
      expect(credits).toEqual([
        expect.objectContaining({
          catalog_item_id: ITEM_ID,
          image_url: PHOTO,
          user_id: 'user-1',
          credit_name: 'Ana Slot',
        }),
      ]);
    });

    test('el administrador puede corregirlo o quitarlo', async () => {
      withPhoto({ image_credit_name: 'Ana Slot' });
      await approve({ image_credit_name: 'Ana' });
      expect(credits[0].credit_name).toBe('Ana');

      withPhoto({ image_credit_name: 'Ana Slot' });
      await approve({ image_credit_name: '' });
      expect(credits).toEqual([]);
    });

    test('sin autor si el usuario no lo pidió o si no se aprueba la foto', async () => {
      withPhoto({});
      await approve({});
      expect(credits).toEqual([]);

      withPhoto({ image_credit_name: 'Ana Slot' });
      await approve({ fields: ['spec_motor'] });
      expect(credits).toEqual([]);
    });

    test('no admite un correo como autor', async () => {
      withPhoto({});
      expect((await approve({ image_credit_name: 'ana@example.com' })).status).toBe(400);
      expect(credits).toEqual([]);
      expect(requestUpdate).toBeNull();
    });

    test('avisa si el autor no se ha podido guardar', async () => {
      withPhoto({ image_credit_name: 'Ana Slot' }, { message: 'sin tabla' });
      const response = await approve({});
      expect(response.status).toBe(200);
      expect(response.body.image_credit_error).toBe('sin tabla');
    });
  });
});
