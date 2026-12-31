const sharp = require('sharp');
const { saveVehicleImagesFromMultipart } = require('../../lib/vehicleImageUpload');

function fakeSupabase({ failThumb = false } = {}) {
  const uploads = [];
  const inserted = [];
  return {
    uploads,
    inserted,
    from: () => ({ insert: async (rows) => { inserted.push(...rows); return { error: null }; } }),
    storage: {
      from: () => ({
        upload: async (path, buffer) => {
          uploads.push({ path, buffer });
          return { error: failThumb && path.includes('-thumb') ? { message: 'fallo' } : null };
        },
        getPublicUrl: (path) => ({
          data: { publicUrl: `https://abcd.supabase.co/storage/v1/object/public/vehicle-images/${path}` },
        }),
      }),
    },
  };
}

async function photo() {
  const buffer = await sharp({ create: { width: 1000, height: 500, channels: 3, background: 'blue' } }).png().toBuffer();
  return { originalname: 'left', mimetype: 'image/png', buffer };
}

describe('saveVehicleImagesFromMultipart', () => {
  const provider = process.env.IMAGE_STORAGE_PROVIDER;
  beforeEach(() => { delete process.env.IMAGE_STORAGE_PROVIDER; });
  afterAll(() => { if (provider !== undefined) process.env.IMAGE_STORAGE_PROVIDER = provider; });
  afterEach(() => jest.restoreAllMocks());

  test('sube también la miniatura junto al original', async () => {
    const supabase = fakeSupabase();
    await saveVehicleImagesFromMultipart(supabase, 'v1', [await photo()], { replacePerView: false });
    const [full, thumb] = supabase.uploads;
    expect(thumb.path).toBe(full.path.replace('.webp', '-thumb.webp'));
    expect((await sharp(thumb.buffer).metadata()).width).toBe(400);
    expect(supabase.inserted).toHaveLength(1);
    expect(supabase.inserted[0].image_url).toContain(full.path);
  });

  test('si la miniatura falla, la foto se guarda igual', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    const supabase = fakeSupabase({ failThumb: true });
    await saveVehicleImagesFromMultipart(supabase, 'v1', [await photo()], { replacePerView: false });
    expect(supabase.inserted).toHaveLength(1);
  });
});
