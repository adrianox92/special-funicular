const { generateVehicleSpecsPDF } = require('../src/utils/pdfGenerator');
const { resolvePublicVehicleCardImage } = require('./publicVehicleCardImage');
const {
  CATALOG_TECH_SPEC_COLUMNS,
  CATALOG_TECH_SPEC_SELECT,
  isEmptyTechSpecValue,
} = require('./catalogTechSpecs');

/** Como en la web: manda la ficha del catálogo y los huecos se rellenan con lo guardado en el coche. */
function mergeTechSpecs(vehicleRow, catalogItem) {
  const merged = {};
  for (const key of CATALOG_TECH_SPEC_COLUMNS) {
    const fromCatalog = catalogItem?.[key];
    merged[key] = isEmptyTechSpecValue(fromCatalog, key) ? vehicleRow[key] : fromCatalog;
  }
  return merged;
}

/**
 * Carga el vehículo, imágenes y specs; genera el buffer PDF.
 * @param {import('@supabase/supabase-js').SupabaseClient} supabase
 * @param {string} vehicleId
 * @param {{ userId?: string | null }} [options] — si `userId` está definido, solo el propietario puede obtener el PDF
 * @returns {Promise<{ pdfBuffer: Buffer, model: string }>}
 */
async function buildVehicleSpecsPdfBuffer(supabase, vehicleId, options = {}) {
  const { userId = null } = options;

  let vQuery = supabase
    .from('vehicles')
    .select(
      `*, catalog_item:slot_catalog_items!catalog_item_id ( limited_edition_total, image_url, ${CATALOG_TECH_SPEC_SELECT} )`,
    )
    .eq('id', vehicleId);
  if (userId != null) {
    vQuery = vQuery.eq('user_id', userId);
  }
  const { data: vehicle, error: vehicleError } = await vQuery.single();
  if (vehicleError || !vehicle) {
    const err = new Error('Vehículo no encontrado');
    err.statusCode = 404;
    throw err;
  }

  const catalogLimitedTotalRaw =
    vehicle.catalog_item && typeof vehicle.catalog_item === 'object'
      ? vehicle.catalog_item.limited_edition_total
      : null;
  const catalogLimitedTotal =
    catalogLimitedTotalRaw != null && Number.isFinite(Number(catalogLimitedTotalRaw))
      ? Number(catalogLimitedTotalRaw)
      : null;
  const { catalog_item: catalogItem, ...vehicleRow } = vehicle;

  const { data: images, error: imagesError } = await supabase
    .from('vehicle_images')
    .select('image_url, view_type')
    .eq('vehicle_id', vehicleId)
    .order('created_at', { ascending: true });
  if (imagesError) {
    console.error('Ficha PDF: error al leer las fotos del coche:', imagesError);
  }
  const imageUrl = resolvePublicVehicleCardImage({
    vehicleImages: images || [],
    catalogImageUrl: catalogItem?.image_url || null,
  });

  const { data: specs, error: specsError } = await supabase
    .from('technical_specs')
    .select('*, components (*)')
    .eq('vehicle_id', vehicleId)
    .order('is_modification', { ascending: true });
  if (specsError) {
    throw specsError;
  }

  const technicalSpecs = (specs || []).filter((spec) => !spec.is_modification);
  const modifications = (specs || []).filter((spec) => spec.is_modification);
  const pdfBuffer = await generateVehicleSpecsPDF(
    {
      ...vehicleRow,
      ...mergeTechSpecs(vehicleRow, catalogItem),
      image: imageUrl,
      catalog_limited_edition_total: catalogLimitedTotal,
    },
    technicalSpecs,
    modifications,
  );
  return { pdfBuffer, model: vehicleRow.model || 'vehiculo' };
}

/**
 * Nombre de fichero seguro a partir del nombre del coche (sin prefijo ficha-tecnica-).
 * Elimina caracteres no válidos en nombres de fichero.
 */
function safeFilenamePart(model) {
  const raw = String(model || '').trim() || 'vehiculo';
  const cleaned = raw
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  const base = (cleaned || 'vehiculo').toLowerCase();
  return base.slice(0, 180);
}

module.exports = { buildVehicleSpecsPdfBuffer, safeFilenamePart };
