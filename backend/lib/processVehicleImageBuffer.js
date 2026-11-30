/**
 * Redimensiona y comprime imágenes de vehículo/catálogo antes de subirlas a Storage.
 * Acepta JPEG, PNG, WebP, GIF y AVIF (también 10/12 bits y YUV 4:4:4).
 * El fichero guardado sale en WebP (o JPEG si se fuerza el formato).
 * Preset alineado con el lote ya recomprimido en producción (free-tier 1GB).
 *
 * Variables de entorno opcionales (overrides; si no existen, valen estos defaults):
 * - VEHICLE_IMAGE_MAX_EDGE_PX: lado largo máximo (default 1400)
 * - VEHICLE_IMAGE_OUTPUT_FORMAT: "webp" (default) o "jpeg"
 * - VEHICLE_IMAGE_WEBP_QUALITY: 1-100 (default 70)
 * - VEHICLE_IMAGE_JPEG_QUALITY: 1-100 (default 85)
 */

const sharp = require('sharp');

const DEFAULT_MAX_EDGE = 1400;
const DEFAULT_THUMB_EDGE = 400;
const DEFAULT_WEBP_QUALITY = 70;
const DEFAULT_JPEG_QUALITY = 85;

function getMaxEdgePx() {
  const raw = process.env.VEHICLE_IMAGE_MAX_EDGE_PX;
  if (raw == null || raw === '') return DEFAULT_MAX_EDGE;
  const n = parseInt(String(raw), 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, 8192) : DEFAULT_MAX_EDGE;
}

function getOutputFormat() {
  const f = String(process.env.VEHICLE_IMAGE_OUTPUT_FORMAT || 'webp').toLowerCase();
  return f === 'jpeg' || f === 'jpg' ? 'jpeg' : 'webp';
}

function getWebpQuality() {
  const raw = process.env.VEHICLE_IMAGE_WEBP_QUALITY;
  if (raw == null || raw === '') return DEFAULT_WEBP_QUALITY;
  const n = parseInt(String(raw), 10);
  return Number.isFinite(n) ? Math.min(100, Math.max(1, n)) : DEFAULT_WEBP_QUALITY;
}

function getJpegQuality() {
  const raw = process.env.VEHICLE_IMAGE_JPEG_QUALITY;
  if (raw == null || raw === '') return DEFAULT_JPEG_QUALITY;
  const n = parseInt(String(raw), 10);
  return Number.isFinite(n) ? Math.min(100, Math.max(1, n)) : DEFAULT_JPEG_QUALITY;
}

/**
 * @param {Buffer} buffer
 * @param {string} [mimetype] hint only
 * @param {{ maxEdgePx?: number }} [options]
 * @returns {Promise<{ buffer: Buffer, contentType: string, ext: string }>}
 */
async function processVehicleImageBuffer(buffer, mimetype, options = {}) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    const err = new Error('Imagen vacía o no válida');
    err.code = 'INVALID_IMAGE';
    throw err;
  }

  const overrideEdge = Number(options.maxEdgePx);
  const maxEdge =
    Number.isFinite(overrideEdge) && overrideEdge > 0
      ? Math.min(overrideEdge, 8192)
      : getMaxEdgePx();
  const format = getOutputFormat();

  try {
    let pipeline = sharp(buffer)
      .rotate()
      .resize(maxEdge, maxEdge, {
        fit: 'inside',
        withoutEnlargement: true,
      });

    let out;
    let contentType;
    let ext;
    if (format === 'jpeg') {
      out = await pipeline.jpeg({ quality: getJpegQuality(), mozjpeg: true }).toBuffer();
      contentType = 'image/jpeg';
      ext = '.jpg';
    } else {
      out = await pipeline.webp({ quality: getWebpQuality() }).toBuffer();
      contentType = 'image/webp';
      ext = '.webp';
    }

    return { buffer: out, contentType, ext };
  } catch (e) {
    const err = new Error(e.message ? `No se pudo procesar la imagen: ${e.message}` : 'No se pudo procesar la imagen');
    err.code = 'INVALID_IMAGE';
    throw err;
  }
}

module.exports = {
  processVehicleImageBuffer,
  getMaxEdgePx,
  getOutputFormat,
  getWebpQuality,
  DEFAULT_MAX_EDGE,
  DEFAULT_THUMB_EDGE,
  DEFAULT_WEBP_QUALITY,
};
