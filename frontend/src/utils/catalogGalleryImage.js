/**
 * URL de la foto de catálogo para la galería del ejemplar.
 * Solo mientras el coche no tenga fotos propias (guardadas o pendientes de subir).
 * No copia el archivo: devuelve la URL ya enlazada del ítem de catálogo.
 *
 * @param {{ catalogImageUrl?: string | null, previews?: Record<string, unknown>, pendingFiles?: Record<string, unknown> }} [input]
 * @returns {string}
 */
function hasFilledEntry(record) {
  if (!record || typeof record !== 'object') return false;
  return Object.values(record).some((value) => {
    if (value == null) return false;
    if (typeof value === 'string') return value.trim() !== '';
    return true;
  });
}

export function catalogGalleryImageUrl(input) {
  const { catalogImageUrl, previews, pendingFiles } = input || {};
  if (hasFilledEntry(previews) || hasFilledEntry(pendingFiles)) return '';
  return String(catalogImageUrl ?? '').trim();
}
