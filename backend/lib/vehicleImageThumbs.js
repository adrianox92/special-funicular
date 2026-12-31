/**
 * Miniaturas `-thumb` (lado largo 400 px) de las fotos de garaje, junto al original y en su mismo proveedor.
 */
const {
  PROVIDER_R2,
  uploadObject,
  getR2Object,
  providerForUrl,
  r2LocationFromPublicUrl,
} = require('./imageObjectStorage');
const { processVehicleImageBuffer, DEFAULT_THUMB_EDGE } = require('./processVehicleImageBuffer');
const { withThumbSuffix, isThumbPath } = require('./catalogImageStorage');
const { VEHICLE_IMAGES_BUCKET, storagePathFromPublicUrl } = require('./vehicleImageStorage');

async function createThumb(supabase, imageUrl, buffer, mimetype) {
  const thumb = await processVehicleImageBuffer(buffer, mimetype, { maxEdgePx: DEFAULT_THUMB_EDGE });
  return uploadObject(
    supabase,
    VEHICLE_IMAGES_BUCKET,
    withThumbSuffix(storagePathFromPublicUrl(imageUrl)),
    thumb.buffer,
    thumb.contentType,
    { upsert: true, provider: providerForUrl(imageUrl) },
  );
}

/** Al subir una foto: si la miniatura falla, la subida sigue adelante. */
async function tryCreateThumb(supabase, imageUrl, buffer, mimetype) {
  try {
    await createThumb(supabase, imageUrl, buffer, mimetype);
  } catch (err) {
    console.warn('[vehicleImageThumbs] no se pudo generar o subir la miniatura:', err.message);
  }
}

async function readOriginal(supabase, imageUrl) {
  if (providerForUrl(imageUrl) === PROVIDER_R2) {
    const location = r2LocationFromPublicUrl(imageUrl);
    return location && getR2Object(VEHICLE_IMAGES_BUCKET, location.objectPath);
  }
  const { data, error } = await supabase.storage
    .from(VEHICLE_IMAGES_BUCKET)
    .download(storagePathFromPublicUrl(imageUrl));
  if (error || !data) return null;
  return { buffer: Buffer.from(await data.arrayBuffer()), contentType: data.type };
}

const pending = new Map();
let queue = Promise.resolve();

/**
 * Crea la miniatura de una foto subida antes de que existieran. De una en una, para no llenar la
 * memoria del servidor cuando un listado pide muchas a la vez.
 * @param {import('@supabase/supabase-js').SupabaseClient} supabase
 * @param {string} imageUrl URL guardada en vehicle_images
 * @returns {Promise<boolean>} false si no hay original del que sacarla
 */
function backfillThumb(supabase, imageUrl) {
  if (!storagePathFromPublicUrl(imageUrl) || isThumbPath(imageUrl)) return Promise.resolve(false);
  if (pending.has(imageUrl)) return pending.get(imageUrl);
  const job = queue.then(async () => {
    const original = await readOriginal(supabase, imageUrl);
    if (!original) return false;
    await createThumb(supabase, imageUrl, original.buffer, original.contentType);
    return true;
  });
  const settled = job.finally(() => pending.delete(imageUrl));
  queue = settled.catch(() => {});
  pending.set(imageUrl, settled);
  return settled;
}

module.exports = { tryCreateThumb, backfillThumb };
