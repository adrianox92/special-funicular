const sharp = require('sharp');
const { setR2ClientForTests, r2LocationFromPublicUrl } = require('../../lib/imageObjectStorage');
const {
  processClubLogo,
  uploadClubLogo,
  removeClubLogo,
  clubLogoDataUrl,
  loadClubBranding,
} = require('../../lib/clubLogo');

const R2_ENV = {
  IMAGE_STORAGE_PROVIDER: 'r2',
  R2_ACCOUNT_ID: 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6',
  R2_ACCESS_KEY_ID: 'key',
  R2_SECRET_ACCESS_KEY: 'secret',
  R2_BUCKET: 'slot-images',
  PUBLIC_IMAGE_ORIGIN: 'https://www.slotdatabase.es',
};

async function pngBuffer(w, h) {
  return sharp({ create: { width: w, height: h, channels: 4, background: { r: 0, g: 0, b: 255, alpha: 0.5 } } })
    .png()
    .toBuffer();
}

describe('clubLogo', () => {
  let sent;
  beforeEach(() => {
    sent = [];
    setR2ClientForTests({
      send: async (cmd) => {
        sent.push(cmd);
        if (cmd.constructor.name === 'GetObjectCommand') {
          return { ContentType: 'image/webp', Body: { transformToByteArray: async () => Uint8Array.from([1, 2, 3]) } };
        }
        return {};
      },
    });
  });
  afterEach(() => setR2ClientForTests(null));

  it('reduce a 512 px como máximo y conserva la transparencia', async () => {
    const out = await processClubLogo(await pngBuffer(1200, 600), 'image/png');
    const meta = await sharp(out.buffer).metadata();
    expect(out.contentType).toBe('image/webp');
    expect(meta.width).toBe(512);
    expect(meta.height).toBe(256);
    expect(meta.hasAlpha).toBe(true);
  });

  it('rechaza formatos no admitidos', async () => {
    await expect(processClubLogo(Buffer.from('x'), 'application/pdf')).rejects.toMatchObject({ code: 'INVALID_IMAGE' });
  });

  it('sube a R2 en club-images/clubs/<id>/', async () => {
    const file = { buffer: await pngBuffer(64, 64), mimetype: 'image/png' };
    const url = await uploadClubLogo(null, 'club-1', file, R2_ENV);
    expect(url).toMatch(/^https:\/\/www\.slotdatabase\.es\/api\/img\/r2\/club-images\/clubs\/club-1\/logo-\d+\.webp$/);
    expect(sent[0].input.Key).toMatch(/^club-images\/clubs\/club-1\/logo-\d+\.webp$/);
    expect(r2LocationFromPublicUrl(url)).toMatchObject({ bucket: 'club-images' });
  });

  it('sin R2 responde 503', async () => {
    const file = { buffer: await pngBuffer(64, 64), mimetype: 'image/png' };
    await expect(uploadClubLogo(null, 'club-1', file, { IMAGE_STORAGE_PROVIDER: 'supabase' })).rejects.toMatchObject({
      status: 503,
    });
  });

  it('borra y lee solo objetos del bucket de clubes', async () => {
    const url = 'https://www.slotdatabase.es/api/img/r2/club-images/clubs/c1/logo-1.webp';
    expect(await removeClubLogo(null, url, R2_ENV)).toEqual({ error: null });
    expect(sent[0].input.Delete.Objects[0].Key).toBe('club-images/clubs/c1/logo-1.webp');

    expect(await clubLogoDataUrl(url, R2_ENV)).toBe('data:image/webp;base64,AQID');
    expect(await clubLogoDataUrl('https://www.slotdatabase.es/api/img/r2/vehicle-images/x.webp', R2_ENV)).toBeNull();
    expect(await clubLogoDataUrl(null, R2_ENV)).toBeNull();
  });

  it('loadClubBranding tolera que falte la columna logo_url', async () => {
    const calls = [];
    const client = {
      from: () => ({
        select: (cols) => {
          calls.push(cols);
          return {
            eq: () => ({
              maybeSingle: async () =>
                cols.includes('logo_url')
                  ? { data: null, error: { message: 'column clubs.logo_url does not exist' } }
                  : { data: { name: 'Club Slot' }, error: null },
            }),
          };
        },
      }),
    };
    expect(await loadClubBranding(client, 'c1')).toEqual({ name: 'Club Slot', logo_url: null });
    expect(calls).toEqual(['name, logo_url', 'name']);
    expect(await loadClubBranding(client, null)).toEqual({ name: null, logo_url: null });
  });
});
