/**
 * Selector de fotos del catálogo.
 * `image/*` en Windows no incluye `.avif`; el servidor convierte el fichero a WebP al guardarlo.
 */
export const CATALOG_IMAGE_ACCEPT = 'image/*,.avif,image/avif';
