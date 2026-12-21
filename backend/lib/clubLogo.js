'use strict';

/**
 * Logo de club: se guarda en Cloudflare R2 (bucket lógico `club-images`) como WebP con transparencia
 * y la URL del proxy va en clubs.logo_url (migración 20261221170000_club_logo).
 */
const sharp = require('sharp');
const {
  PROVIDER_R2,
  uploadProvider,
  uploadObject,
  removeObjects,
  getR2Object,
  r2LocationFromPublicUrl,
} = require('./imageObjectStorage');

const CLUB_IMAGES_BUCKET = 'club-images';
const LOGO_MAX_EDGE = 512;
const LOGO_MAX_BYTES = 5 * 1024 * 1024;
const LOGO_MIME_TYPES = Object.freeze(['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']);

function codedError(message, code, status = 400) {
  const e = new Error(message);
  e.code = code;
  e.status = status;
  return e;
}

/**
 * Redimensiona (lado largo ≤ 512 px, sin ampliar) y convierte a WebP conservando la transparencia.
 * @param {Buffer} buffer
 * @param {string} mimetype
 */
async function processClubLogo(buffer, mimetype) {
  if (!LOGO_MIME_TYPES.includes(String(mimetype || '').toLowerCase())) {
    throw codedError('Formato no admitido: usa PNG, JPG, WebP o SVG', 'INVALID_IMAGE');
  }
  try {
    const out = await sharp(buffer, { density: 300 })
      .rotate()
      .resize(LOGO_MAX_EDGE, LOGO_MAX_EDGE, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 90, alphaQuality: 100 })
      .toBuffer();
    return { buffer: out, contentType: 'image/webp', ext: '.webp' };
  } catch {
    throw codedError('No se pudo leer la imagen', 'INVALID_IMAGE');
  }
}

/**
 * Sube el logo a R2 y devuelve su URL pública. Solo R2: sin él responde 503.
 * @param {import('@supabase/supabase-js').SupabaseClient} supabase
 * @param {string} clubId
 * @param {{ buffer: Buffer, mimetype: string }} file
 */
async function uploadClubLogo(supabase, clubId, file, env = process.env) {
  if (uploadProvider(env) !== PROVIDER_R2) {
    throw codedError('El almacenamiento de imágenes (R2) no está configurado', 'STORAGE_UNAVAILABLE', 503);
  }
  const processed = await processClubLogo(file.buffer, file.mimetype);
  const objectPath = `clubs/${clubId}/logo-${Date.now()}${processed.ext}`;
  return uploadObject(supabase, CLUB_IMAGES_BUCKET, objectPath, processed.buffer, processed.contentType, { env });
}

/** Borra el objeto de un logo anterior. Nunca lanza: devuelve el error si lo hay. */
async function removeClubLogo(supabase, publicUrl, env = process.env) {
  const loc = r2LocationFromPublicUrl(publicUrl);
  if (!loc || loc.bucket !== CLUB_IMAGES_BUCKET) return { error: null };
  return removeObjects(supabase, PROVIDER_R2, loc.bucket, [loc.objectPath], env);
}

/**
 * Logo como data URL (para dibujarlo en un canvas sin problemas de CORS). null si no hay o falla.
 * @param {string|null} publicUrl
 */
async function clubLogoDataUrl(publicUrl, env = process.env) {
  const loc = r2LocationFromPublicUrl(publicUrl);
  if (!loc || loc.bucket !== CLUB_IMAGES_BUCKET) return null;
  try {
    const obj = await getR2Object(loc.bucket, loc.objectPath, env);
    if (!obj || !String(obj.contentType).startsWith('image/')) return null;
    return `data:${obj.contentType};base64,${obj.buffer.toString('base64')}`;
  } catch (e) {
    console.warn('[clubLogo] no se pudo leer el logo:', e.message);
    return null;
  }
}

/**
 * Nombre y logo del club. Tolera que la columna logo_url aún no exista (migración sin aplicar).
 * @param {import('@supabase/supabase-js').SupabaseClient} client
 * @param {string|null} clubId
 * @returns {Promise<{ name: string|null, logo_url: string|null }>}
 */
async function loadClubBranding(client, clubId) {
  const empty = { name: null, logo_url: null };
  if (!clubId || !client) return empty;
  const withLogo = await client.from('clubs').select('name, logo_url').eq('id', clubId).maybeSingle();
  if (!withLogo.error) {
    return { name: withLogo.data?.name || null, logo_url: withLogo.data?.logo_url || null };
  }
  const plain = await client.from('clubs').select('name').eq('id', clubId).maybeSingle();
  return { name: plain.data?.name || null, logo_url: null };
}

module.exports = {
  CLUB_IMAGES_BUCKET,
  LOGO_MAX_BYTES,
  LOGO_MIME_TYPES,
  processClubLogo,
  uploadClubLogo,
  removeClubLogo,
  clubLogoDataUrl,
  loadClubBranding,
};
