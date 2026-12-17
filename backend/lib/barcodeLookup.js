'use strict';

const { CATALOG_TECH_SPEC_SELECT } = require('./catalogTechSpecs');
const { gtinCandidates } = require('./barcodeGtin');

const LOOKUP_SELECT = [
  'id',
  'reference',
  'ean',
  'manufacturer_id',
  'manufacturer',
  'manufacturer_logo_url',
  'model_name',
  'vehicle_type',
  'traction',
  'motor_position',
  'commercial_release_year',
  'discontinued',
  'upcoming_release',
  'dorsal',
  'limited_edition',
  'limited_edition_total',
  'real_race_results_url',
  'real_race_photos_url',
  'image_url',
  CATALOG_TECH_SPEC_SELECT,
].join(', ');

const SOURCES = new Set(['camera', 'manual', 'typed']);
const SURFACES = new Set(['mobile_pwa', 'mobile_web', 'desktop']);

function normalizeEnum(value, allowed) {
  const s = String(value ?? '').trim();
  return allowed.has(s) ? s : null;
}

async function findCatalogItemsByGtin(sb, parsed) {
  const candidates = gtinCandidates(parsed);
  if (!candidates.length) return [];
  const [itemsRes, aliasRes] = await Promise.all([
    sb.from('slot_catalog_items_with_ratings').select(LOOKUP_SELECT).in('ean', candidates).limit(20),
    sb.from('slot_catalog_item_aliases').select('catalog_item_id').in('ean', candidates).limit(20),
  ]);
  if (itemsRes.error) throw new Error(itemsRes.error.message);
  if (aliasRes.error) throw new Error(aliasRes.error.message);
  const byId = new Map();
  for (const row of itemsRes.data || []) byId.set(row.id, row);
  const missing = [...new Set((aliasRes.data || []).map((row) => row.catalog_item_id).filter(Boolean))]
    .filter((id) => !byId.has(id));
  if (missing.length) {
    const extra = await sb
      .from('slot_catalog_items_with_ratings')
      .select(LOOKUP_SELECT)
      .in('id', missing)
      .limit(20);
    if (extra.error) throw new Error(extra.error.message);
    for (const row of extra.data || []) byId.set(row.id, row);
  }
  return [...byId.values()];
}

/**
 * El fallo de registro no debe cambiar la respuesta al usuario.
 */
async function recordBarcodeMiss(svc, { parsed, userId, source, surface, scanSessionId }) {
  if (!svc || !parsed || !SOURCES.has(source) || !SURFACES.has(surface) || !scanSessionId) return;
  try {
    const { error } = await svc.rpc('record_barcode_scan_miss', {
      p_normalized_ean: parsed.normalized,
      p_format: parsed.format,
      p_raw_code: parsed.raw,
      p_user_id: userId || null,
      p_source: source,
      p_surface: surface,
      p_scan_session_id: scanSessionId,
    });
    if (error) return;
  } catch {
    /* silencioso */
  }
}

module.exports = {
  LOOKUP_SELECT,
  normalizeEnum,
  SOURCES,
  SURFACES,
  findCatalogItemsByGtin,
  recordBarcodeMiss,
};
