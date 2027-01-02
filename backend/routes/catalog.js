/**
 * Catálogo slot — Admin: CRUD, importación, colas y aprobaciones.
 * Usuarios autenticados: sugerencias, valoraciones, GET /search y /my-requests.
 */
const express = require('express');
const multer = require('multer');
const { parse } = require('csv-parse/sync');
const XLSX = require('xlsx');
const { createUserScopedClient, getServiceClient } = require('../lib/supabaseClients');
const authMiddleware = require('../middleware/auth');
const { assertLicenseAdmin } = require('../lib/licenseAdminAuth');
const {
  uploadCatalogImageBuffer,
  uploadBrandLogoBuffer,
  removeCatalogObjectByPublicUrl,
} = require('../lib/catalogImageStorage');
const { catalogContributionsLimiter, barcodeLookupLimiter } = require('../middleware/rateLimits');
const { isExcelImportFile, normalizeBlankColumnHeaders } = require('../lib/vehicleImport');
const { parseImportCommercialReleaseYear } = require('../lib/importDateParse');
const { fetchSupabaseRangePage } = require('../lib/supabaseRangePage');
const { catalogCarIdentityColumns } = require('../lib/catalogCarIdentity');
const {
  computeCatalogDashboardStats,
  aggregateCompletenessByManufacturerId,
  applyCatalogItemsMissingFilter,
} = require('../lib/catalogCompleteness');
const {
  parseCatalogTechSpecsFromBody,
  CATALOG_TECH_SPEC_SELECT,
  CATALOG_TECH_SPEC_COLUMNS,
  CATALOG_TECH_SPEC_NUM_FIELDS,
} = require('../lib/catalogTechSpecs');
const {
  parseApprovedFieldsFromBody,
  computeReviewOutcome,
} = require('../lib/catalogChangeRequestReview');
const {
  parseCreditName,
  suggestedCreditName,
  fetchPilotNames,
  saveImageCredit,
} = require('../lib/catalogImageCredit');
const {
  parseEanFromBody,
  parseAliasesFromBody,
  parseImportAliases,
  attachAliasesToCatalogItems,
  findCatalogItemIdsByAliasOrEan,
  catalogReferenceOrClause,
  replaceCatalogItemAliases,
  upsertCatalogItemAliases,
  mapAliasWriteError,
  findCatalogItemIdByReferenceOrAlias,
  normalizeEan,
} = require('../lib/catalogAliases');
const { suggestCatalogItemsForVehicle } = require('../lib/catalogVehicleSuggest');
const { searchIndex } = require('../lib/catalogSearch');
const {
  fetchRowsInOrder,
  getCatalogSearchIndex,
  markCatalogSearchStale,
} = require('../lib/catalogSearchStore');
const { parseGtin } = require('../lib/barcodeGtin');
const {
  normalizeEnum,
  SOURCES,
  SURFACES,
  findCatalogItemsByGtin,
  recordBarcodeMiss,
} = require('../lib/barcodeLookup');
const {
  listBarcodeMisses,
  linkBarcodeMiss,
  markBarcodeMissCreated,
  ignoreBarcodeMiss,
} = require('../lib/barcodeAdmin');

const router = express.Router();

const SEARCH_DEFAULT_LIMIT = 20;
const SEARCH_MAX_LIMIT = 50;
const SEARCH_SELECT = `id, reference, ean, manufacturer_id, manufacturer, manufacturer_logo_url, model_name, vehicle_type, traction, motor_position, commercial_release_year, discontinued, upcoming_release, dorsal, limited_edition, limited_edition_total, real_race_results_url, real_race_photos_url, image_url, ${CATALOG_TECH_SPEC_SELECT}`;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
});

function escapeIlikePattern(s) {
  return String(s).replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}

function isUuid(id) {
  return (
    typeof id === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)
  );
}

function normalizeReference(ref) {
  return String(ref ?? '')
    .trim()
    .toUpperCase();
}

function normalizeManufacturer(m) {
  return String(m ?? '').trim();
}

/** null = sin prefijo; string MAYÚSCULAS; invalid = error humano */
function parseReferencePrefixFromBody(raw) {
  if (raw == null || raw === '') return { prefix: null };
  const s = String(raw).trim();
  if (!s) return { prefix: null };
  if (!/^[A-Za-z][A-Za-z0-9]{0,23}$/.test(s)) {
    return {
      invalid: true,
      message: 'reference_prefix: letra inicial; hasta 24 caracteres alfanuméricos; sin espacios',
    };
  }
  return { prefix: s.toUpperCase() };
}

function parseOptionalYear(raw) {
  if (raw == null || raw === '') return null;
  const s = String(raw).trim();
  const n = parseInt(s, 10);
  if (!Number.isFinite(n) || n < 1900 || n > 2100) return null;
  return n;
}

/** Año desde texto, número o fecha ISO / serial Excel (import CSV/Excel). */
function parseYearFromImportCell(raw) {
  return parseImportCommercialReleaseYear(raw);
}

function parseYearFromBody(raw) {
  if (raw == null || raw === '') return null;
  const y = parseOptionalYear(raw);
  if (y != null) return y;
  return parseYearFromImportCell(raw);
}

function resolveCatalogYearFromPatch(patch, item) {
  if (patch.commercial_release_year !== undefined) {
    if (patch.commercial_release_year === null || patch.commercial_release_year === '') return null;
    const y = parseYearFromBody(patch.commercial_release_year);
    if (y != null) return y;
  }
  if (patch.commercial_release_date != null && patch.commercial_release_date !== '') {
    const y = parseYearFromImportCell(patch.commercial_release_date);
    if (y != null) return y;
  }
  return item.commercial_release_year ?? null;
}

/** Tipo de vehículo (misma semántica que vehicles.type). */
function parseOptionalVehicleType(raw) {
  if (raw == null || raw === '') return null;
  const s = String(raw).trim();
  return s === '' ? null : s;
}

/** Tracción (texto libre, como en vehicles.traction). */
function parseOptionalTraction(raw) {
  return parseOptionalVehicleType(raw);
}

/** Posición del motor: inline | angular | transverse. */
function parseOptionalMotorPosition(raw) {
  if (raw == null || raw === '') return null;
  const s = String(raw).trim().toLowerCase();
  if (s === 'inline' || s === 'angular' || s === 'transverse') return s;
  if (s === 'en_linea' || s === 'en línea' || s === 'en linea' || s === 'lineal') return 'inline';
  if (s === 'en_angular' || s === 'en angular') return 'angular';
  if (s === 'transversal' || s === 'transversa' || s === 'en_transversal' || s === 'en transversal') return 'transverse';
  return null;
}

function parseMotorPositionFromImportCell(raw) {
  return parseOptionalMotorPosition(raw);
}

/** Boolean desde multipart (true/false/on) o JSON. Por defecto false si no viene. */
function parseBodyBool(raw) {
  if (raw === undefined || raw === null || raw === '') return false;
  if (typeof raw === 'boolean') return raw;
  const s = String(raw).trim().toLowerCase();
  return s === 'true' || s === '1' || s === 'on' || s === 'yes' || s === 'sí' || s === 'si';
}

function parseOptionalBoolFromImportCell(raw) {
  if (raw === undefined || raw === null || raw === '') return false;
  if (typeof raw === 'boolean') return raw;
  const s = String(raw).trim().toLowerCase();
  if (['1', 'true', 'yes', 'sí', 'si', 'x', 's'].includes(s)) return true;
  if (['0', 'false', 'no', 'n'].includes(s)) return false;
  return false;
}

function normCatalogDorsal(raw) {
  if (raw == null || raw === '') return null;
  const s = String(raw).trim();
  return s === '' ? null : s;
}

function parseCatalogLimitedEditionTotal(raw) {
  if (raw == null || raw === '') return null;
  const n = parseInt(String(raw).trim(), 10);
  return Number.isFinite(n) && n >= 1 ? n : null;
}

/** Primer valor no vacío de la fila de importación por lista de nombres de columna posibles. */
function catalogImportPick(row, aliases) {
  for (const name of aliases) {
    if (!Object.prototype.hasOwnProperty.call(row, name)) continue;
    const v = row[name];
    if (v !== undefined && v !== null && String(v).trim() !== '') return v;
  }
  const lowerMap = new Map();
  for (const k of Object.keys(row)) {
    lowerMap.set(String(k).trim().toLowerCase(), row[k]);
  }
  for (const name of aliases) {
    const v = lowerMap.get(String(name).trim().toLowerCase());
    if (v !== undefined && v !== null && String(v).trim() !== '') return v;
  }
  return undefined;
}

function adminGuard(req, res, next) {
  if (!assertLicenseAdmin(req, res)) return;
  next();
}

/**
 * Rutas admin de catálogo: usar service role en PostgREST para leer/escribir tablas base
 * (slot_catalog_items, slot_catalog_brands) aunque falten GRANT a authenticated o RLS filtre.
 * Sin service key se mantiene el cliente JWT ya asignado en router.use.
 */
function adminCatalogServiceDb(req, res, next) {
  const svc = getServiceClient();
  if (svc) req.supabase = svc;
  next();
}

async function fetchAllSlotCatalogRowsForStats(sb) {
  const pageSize = 1000;
  let from = 0;
  const all = [];
  for (;;) {
    const { data, error } = await sb
      .from('slot_catalog_items')
      .select('model_name, vehicle_type, traction, motor_position, image_url, commercial_release_year, dorsal')
      .order('id', { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) throw new Error(error.message);
    if (!data?.length) break;
    all.push(...data);
    if (data.length < pageSize) break;
    from += pageSize;
  }
  return all;
}

function parseRatingBody(raw) {
  const n = parseInt(String(raw ?? ''), 10);
  if (!Number.isFinite(n) || n < 1 || n > 5) return null;
  return n;
}

/** Resuelve UUID de marca por nombre (trim, case-insensitive) vía RPC en BD. */
async function findBrandIdByName(sb, raw) {
  const s = normalizeManufacturer(raw);
  if (!s) return null;
  const { data, error } = await sb.rpc('slot_catalog_brand_id_by_name', { p_name: s });
  if (error) return null;
  return data || null;
}

async function resolveManufacturerIdFromBody(reqBody, existingManufacturerId, sb) {
  if (reqBody.manufacturer_id != null && String(reqBody.manufacturer_id).trim() !== '') {
    return String(reqBody.manufacturer_id).trim();
  }
  if (reqBody.manufacturer != null && String(reqBody.manufacturer).trim() !== '') {
    return await findBrandIdByName(sb, reqBody.manufacturer);
  }
  return existingManufacturerId ?? null;
}

async function enrichInsertRequestsWithBrandNames(sb, rows) {
  if (!rows?.length) return rows || [];
  const ids = [...new Set(rows.map((r) => r.proposed_manufacturer_id).filter(Boolean))];
  if (!ids.length) return rows;
  const { data: brands } = await sb.from('slot_catalog_brands').select('id,name').in('id', ids);
  const m = new Map((brands || []).map((b) => [b.id, b.name]));
  return rows.map((r) => ({
    ...r,
    proposed_manufacturer: m.get(r.proposed_manufacturer_id) ?? null,
  }));
}

function normOptionalStr(v) {
  if (v == null) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
}

/** URL absoluta http(s) o null. Texto no vacío inválido → { ok: false, error }. */
function parseOptionalAbsoluteHttpUrl(raw) {
  if (raw == null) return { ok: true, value: null };
  const s = String(raw).trim();
  if (s === '') return { ok: true, value: null };
  try {
    const u = new URL(s);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') {
      return { ok: false, error: 'La URL debe usar http o https' };
    }
    return { ok: true, value: u.toString() };
  } catch {
    return { ok: false, error: 'URL no válida' };
  }
}

function normYearForDiff(v) {
  if (v == null || v === '') return null;
  const n = typeof v === 'number' ? v : parseInt(String(v), 10);
  return Number.isFinite(n) ? n : null;
}

const TECH_SPEC_NUM = new Set(CATALOG_TECH_SPEC_NUM_FIELDS);
const TECH_SPEC_LIGHTS = new Set(['spec_front_lights', 'spec_rear_lights']);

const TECH_SPEC_DIFF_LABELS = {
  spec_scale: 'Escala',
  spec_body: 'Carrocería',
  spec_color: 'Color',
  spec_motor: 'Motor',
  spec_pinion_gear: 'Piñón / corona',
  spec_front_wheels: 'Ruedas delanteras',
  spec_rear_wheels: 'Ruedas traseras',
  spec_length_mm: 'Longitud (mm)',
  spec_height_mm: 'Altura (mm)',
  spec_wheelbase_mm: 'Distancia entre ejes (mm)',
  spec_front_track_mm: 'Vía delantera (mm)',
  spec_rear_track_mm: 'Vía trasera (mm)',
  spec_front_axle_length_mm: 'Eje delantero (mm)',
  spec_rear_axle_length_mm: 'Eje trasero (mm)',
  spec_front_rim_diameter_mm: 'Diámetro llanta delantera (mm)',
  spec_rear_rim_diameter_mm: 'Diámetro llanta trasera (mm)',
  spec_weight_g: 'Peso (g)',
  spec_magnet: 'Imán',
  spec_front_lights: 'Luces delanteras',
  spec_rear_lights: 'Luces traseras',
  spec_system: 'Sistema',
  spec_front_rim: 'Llanta delantera',
  spec_rear_rim: 'Llanta trasera',
};

const TECH_SPEC_RIM_LABELS = {
  plastic: 'Plástico',
  aluminum: 'Aluminio',
  magnesium: 'Magnesio',
};

const TECH_SPEC_SYSTEM_LABELS = {
  analog: 'Analógico',
  digital: 'Digital',
};

function normSpecForDiff(field, value) {
  if (TECH_SPEC_LIGHTS.has(field)) {
    return value === true || value === 'true' || value === '1';
  }
  if (field === 'spec_magnet') {
    if (value === true || value === 'true' || value === '1') return true;
    if (value === false || value === 'false' || value === '0') return false;
    return null;
  }
  if (TECH_SPEC_NUM.has(field)) {
    if (value == null || value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  if (value == null || String(value).trim() === '') return null;
  const s = String(value).trim();
  return s === '' ? null : s;
}

function formatSpecDiff(field, value) {
  const n = normSpecForDiff(field, value);
  if (n == null) return '—';
  if (field === 'spec_magnet' || TECH_SPEC_LIGHTS.has(field)) return n === true ? 'Sí' : 'No';
  if (field === 'spec_system') return TECH_SPEC_SYSTEM_LABELS[n] || String(n);
  if (field === 'spec_front_rim' || field === 'spec_rear_rim') return TECH_SPEC_RIM_LABELS[n] || String(n);
  return String(n);
}

function pushTechSpecDiffs(changes, item, patch) {
  if (!patch || typeof patch !== 'object') return;
  for (const field of CATALOG_TECH_SPEC_COLUMNS) {
    if (!Object.prototype.hasOwnProperty.call(patch, field)) continue;
    const after = normSpecForDiff(field, patch[field]);
    if (!item) {
      if (after == null || (TECH_SPEC_LIGHTS.has(field) && after === false)) continue;
      changes.push({
        field,
        label: TECH_SPEC_DIFF_LABELS[field] || field,
        before: '—',
        after: formatSpecDiff(field, patch[field]),
      });
      continue;
    }
    const before = normSpecForDiff(field, item[field]);
    if (before === after) continue;
    changes.push({
      field,
      label: TECH_SPEC_DIFF_LABELS[field] || field,
      before: formatSpecDiff(field, item[field]),
      after: formatSpecDiff(field, patch[field]),
    });
  }
}

function techSpecsFromPatch(patch, approvedSet) {
  const out = {};
  if (!patch || typeof patch !== 'object') return out;
  for (const field of CATALOG_TECH_SPEC_COLUMNS) {
    if (!Object.prototype.hasOwnProperty.call(patch, field)) continue;
    if (approvedSet && !approvedSet.has(field)) continue;
    out[field] = patch[field];
  }
  return out;
}

/**
 * UPDATE de ficha aplicando el proposed_patch.
 * `approvedSet` null → se escribe el patch completo (comportamiento histórico de master:
 * incluye spec_* y catalogCarIdentityColumns).
 * Con set → solo las claves aprobadas (el resto del ítem no se toca).
 */
function buildCatalogItemUpdateFromApprovedPatch(item, patch, approvedSet) {
  const all = !approvedSet;
  const include = (field) => all || approvedSet.has(field);
  const src = patch && typeof patch === 'object' ? patch : {};
  const update = { updated_at: new Date().toISOString() };

  if (include('manufacturer_id')) {
    update.manufacturer_id =
      src.manufacturer_id !== undefined && src.manufacturer_id !== null
        ? String(src.manufacturer_id)
        : item.manufacturer_id;
  }
  if (include('model_name')) {
    update.model_name = src.model_name ?? item.model_name;
    Object.assign(update, catalogCarIdentityColumns(update.model_name, item.car_identity_source));
  }
  if (include('vehicle_type')) {
    update.vehicle_type = src.vehicle_type !== undefined ? src.vehicle_type : item.vehicle_type;
  }
  if (include('traction')) {
    update.traction = src.traction !== undefined ? src.traction : item.traction;
  }
  if (include('motor_position')) {
    update.motor_position =
      src.motor_position !== undefined ? parseOptionalMotorPosition(src.motor_position) : item.motor_position;
  }
  if (include('commercial_release_year') || include('commercial_release_date')) {
    update.commercial_release_year = resolveCatalogYearFromPatch(src, item);
  }
  if (include('discontinued')) {
    update.discontinued = src.discontinued !== undefined ? Boolean(src.discontinued) : Boolean(item.discontinued);
  }
  if (include('upcoming_release')) {
    update.upcoming_release =
      src.upcoming_release !== undefined ? Boolean(src.upcoming_release) : Boolean(item.upcoming_release);
  }
  if (include('dorsal')) {
    update.dorsal = src.dorsal !== undefined ? normCatalogDorsal(src.dorsal) : normCatalogDorsal(item.dorsal);
  }
  if (include('limited_edition') || include('limited_edition_total')) {
    const le = include('limited_edition')
      ? src.limited_edition !== undefined
        ? Boolean(src.limited_edition)
        : Boolean(item.limited_edition)
      : Boolean(item.limited_edition);
    const lt = include('limited_edition_total')
      ? src.limited_edition_total !== undefined
        ? parseCatalogLimitedEditionTotal(src.limited_edition_total)
        : parseCatalogLimitedEditionTotal(item.limited_edition_total)
      : parseCatalogLimitedEditionTotal(item.limited_edition_total);
    if (include('limited_edition')) update.limited_edition = le;
    update.limited_edition_total = le ? lt : null;
  }
  if (include('real_race_results_url')) {
    update.real_race_results_url =
      src.real_race_results_url !== undefined ? src.real_race_results_url : item.real_race_results_url;
  }
  if (include('real_race_photos_url')) {
    update.real_race_photos_url =
      src.real_race_photos_url !== undefined ? src.real_race_photos_url : item.real_race_photos_url;
  }
  if (include('image_url')) {
    update.image_url = src.image_url ?? null;
  }

  Object.assign(update, techSpecsFromPatch(src, all ? null : approvedSet));
  return update;
}

/**
 * Comparación ítem actual vs proposed_patch para la cola admin (solo campos que cambian).
 */
function computeCatalogChangeFieldDiffs(item, patch, brandNameById) {
  const changes = [];
  if (!patch) return changes;

  const brandLabel = (id) => {
    if (id == null || id === '') return '—';
    const s = String(id);
    return brandNameById.get(s) ?? s;
  };

  if (item) {
    const curM = String(item.manufacturer_id ?? '');
    const nextM = String(patch.manufacturer_id ?? item.manufacturer_id ?? '');
    if (curM !== nextM) {
      changes.push({
        field: 'manufacturer_id',
        label: 'Marca',
        before: brandLabel(curM),
        after: brandLabel(nextM),
      });
    }
  }

  const curModel = item ? normOptionalStr(item.model_name) : null;
  const propModel = normOptionalStr(patch.model_name);
  if (item && curModel !== propModel) {
    changes.push({
      field: 'model_name',
      label: 'Nombre / modelo',
      before: curModel ?? '—',
      after: propModel ?? '—',
    });
  }

  const curVt = item ? normOptionalStr(item.vehicle_type) : null;
  const propVt = normOptionalStr(patch.vehicle_type);
  if (item && curVt !== propVt) {
    changes.push({ field: 'vehicle_type', label: 'Tipo', before: curVt ?? '—', after: propVt ?? '—' });
  }

  const curTr = item ? normOptionalStr(item.traction) : null;
  const propTr = normOptionalStr(patch.traction);
  if (item && curTr !== propTr) {
    changes.push({ field: 'traction', label: 'Tracción', before: curTr ?? '—', after: propTr ?? '—' });
  }

  const curMp = item ? normOptionalStr(item.motor_position) : null;
  const propMp = normOptionalStr(patch.motor_position);
  if (item && curMp !== propMp) {
    changes.push({
      field: 'motor_position',
      label: 'Motor',
      before: curMp ?? '—',
      after: propMp ?? '—',
    });
  }

  const curY = item ? normYearForDiff(item.commercial_release_year) : null;
  const propY = normYearForDiff(patch.commercial_release_year);
  if (item && curY !== propY) {
    changes.push({
      field: 'commercial_release_year',
      label: 'Año',
      before: curY != null ? String(curY) : '—',
      after: propY != null ? String(propY) : '—',
    });
  }

  const curD = item ? Boolean(item.discontinued) : null;
  const propD = Boolean(patch.discontinued);
  if (item && curD !== propD) {
    changes.push({
      field: 'discontinued',
      label: 'Descatalogado',
      before: curD ? 'Sí' : 'No',
      after: propD ? 'Sí' : 'No',
    });
  }

  const curU = item ? Boolean(item.upcoming_release) : null;
  const propU = Boolean(patch.upcoming_release);
  if (item && curU !== propU) {
    changes.push({
      field: 'upcoming_release',
      label: 'Próximo lanzamiento',
      before: curU ? 'Sí' : 'No',
      after: propU ? 'Sí' : 'No',
    });
  }

  const curDorsal = item ? normOptionalStr(item.dorsal) : null;
  const propDorsal = normOptionalStr(patch.dorsal);
  if (item && curDorsal !== propDorsal) {
    changes.push({
      field: 'dorsal',
      label: 'Dorsal',
      before: curDorsal ?? '—',
      after: propDorsal ?? '—',
    });
  }

  const curLe = item ? Boolean(item.limited_edition) : null;
  const propLe = Boolean(patch.limited_edition);
  if (item && curLe !== propLe) {
    changes.push({
      field: 'limited_edition',
      label: 'Edición limitada',
      before: curLe ? 'Sí' : 'No',
      after: propLe ? 'Sí' : 'No',
    });
  }

  const curLt = item && item.limited_edition_total != null ? Number(item.limited_edition_total) : null;
  const propLt =
    patch.limited_edition_total !== undefined && patch.limited_edition_total !== null && patch.limited_edition_total !== ''
      ? parseCatalogLimitedEditionTotal(patch.limited_edition_total)
      : null;
  if (item && curLt !== propLt) {
    changes.push({
      field: 'limited_edition_total',
      label: 'Tirada (ed. limitada)',
      before: curLt != null ? String(curLt) : '—',
      after: propLt != null ? String(propLt) : '—',
    });
  }

  if (item && patch.real_race_results_url !== undefined) {
    const curRr = normOptionalStr(item.real_race_results_url);
    const propRr = normOptionalStr(patch.real_race_results_url);
    if (curRr !== propRr) {
      changes.push({
        field: 'real_race_results_url',
        label: 'Resultados carrera real',
        before: curRr ?? '—',
        after: propRr ?? '—',
      });
    }
  }
  if (item && patch.real_race_photos_url !== undefined) {
    const curRp = normOptionalStr(item.real_race_photos_url);
    const propRp = normOptionalStr(patch.real_race_photos_url);
    if (curRp !== propRp) {
      changes.push({
        field: 'real_race_photos_url',
        label: 'Fotos carrera real',
        before: curRp ?? '—',
        after: propRp ?? '—',
      });
    }
  }

  const curImg = item ? normOptionalStr(item.image_url) : null;
  const propImg = normOptionalStr(patch.image_url);
  if (item && curImg !== propImg) {
    changes.push({
      field: 'image_url',
      label: 'Imagen',
      before: curImg,
      after: propImg,
      kind: 'image',
    });
  }

  pushTechSpecDiffs(changes, item, patch);
  return changes;
}

/** Si el ítem ya no existe, igual mostramos los valores pretendidos en la cola. */
function proposedPatchToFallbackDiffs(patch, brandNameById) {
  const changes = [];
  if (!patch) return changes;
  const bl = (id) => {
    if (id == null || id === '') return '—';
    return brandNameById.get(String(id)) ?? String(id);
  };
  if (patch.manufacturer_id != null && String(patch.manufacturer_id).trim() !== '') {
    changes.push({
      field: 'manufacturer_id',
      label: 'Marca',
      before: '—',
      after: bl(patch.manufacturer_id),
    });
  }
  if (patch.model_name != null && String(patch.model_name).trim() !== '') {
    changes.push({
      field: 'model_name',
      label: 'Nombre / modelo',
      before: '—',
      after: String(patch.model_name).trim(),
    });
  }
  const vt = normOptionalStr(patch.vehicle_type);
  if (vt) changes.push({ field: 'vehicle_type', label: 'Tipo', before: '—', after: vt });
  const tr = normOptionalStr(patch.traction);
  if (tr) changes.push({ field: 'traction', label: 'Tracción', before: '—', after: tr });
  const mp = normOptionalStr(patch.motor_position);
  if (mp) changes.push({ field: 'motor_position', label: 'Motor', before: '—', after: mp });
  const y = normYearForDiff(patch.commercial_release_year);
  if (y != null) {
    changes.push({
      field: 'commercial_release_year',
      label: 'Año',
      before: '—',
      after: String(y),
    });
  }
  if (patch.discontinued !== undefined) {
    changes.push({
      field: 'discontinued',
      label: 'Descatalogado',
      before: '—',
      after: patch.discontinued ? 'Sí' : 'No',
    });
  }
  if (patch.upcoming_release !== undefined) {
    changes.push({
      field: 'upcoming_release',
      label: 'Próximo lanzamiento',
      before: '—',
      after: patch.upcoming_release ? 'Sí' : 'No',
    });
  }
  const d0 = normOptionalStr(patch.dorsal);
  if (d0) {
    changes.push({ field: 'dorsal', label: 'Dorsal', before: '—', after: d0 });
  }
  if (patch.limited_edition !== undefined) {
    changes.push({
      field: 'limited_edition',
      label: 'Edición limitada',
      before: '—',
      after: patch.limited_edition ? 'Sí' : 'No',
    });
  }
  const lt0 = parseCatalogLimitedEditionTotal(patch.limited_edition_total);
  if (lt0 != null) {
    changes.push({
      field: 'limited_edition_total',
      label: 'Tirada (ed. limitada)',
      before: '—',
      after: String(lt0),
    });
  }
  const img = normOptionalStr(patch.image_url);
  if (img) {
    changes.push({
      field: 'image_url',
      label: 'Imagen',
      before: null,
      after: img,
      kind: 'image',
    });
  }
  if (patch.real_race_results_url !== undefined) {
    const rr = normOptionalStr(patch.real_race_results_url);
    changes.push({
      field: 'real_race_results_url',
      label: 'Resultados carrera real',
      before: '—',
      after: rr ?? '—',
    });
  }
  if (patch.real_race_photos_url !== undefined) {
    const rp = normOptionalStr(patch.real_race_photos_url);
    changes.push({
      field: 'real_race_photos_url',
      label: 'Fotos carrera real',
      before: '—',
      after: rp ?? '—',
    });
  }
  pushTechSpecDiffs(changes, null, patch);
  return changes;
}

const CATALOG_ITEM_SUMMARY_SELECT =
  `id, reference, manufacturer_id, manufacturer, model_name, vehicle_type, traction, motor_position, commercial_release_year, discontinued, upcoming_release, dorsal, limited_edition, limited_edition_total, real_race_results_url, real_race_photos_url, image_url, ${CATALOG_TECH_SPEC_SELECT}`;

async function fetchChangeRequestCatalogItemsById(sb, rows) {
  const itemIds = [...new Set(rows.map((r) => r.catalog_item_id).filter(Boolean))];
  let itemsById = new Map();
  if (itemIds.length) {
    const { data: items, error } = await sb
      .from('slot_catalog_items_with_ratings')
      .select(CATALOG_ITEM_SUMMARY_SELECT)
      .in('id', itemIds);
    if (error) {
      console.warn('[catalog] fetchChangeRequestCatalogItemsById', error.message);
    } else {
      itemsById = new Map((items || []).map((it) => [it.id, it]));
    }
  }
  return itemsById;
}

function toCatalogItemSummary(item) {
  if (!item) return null;
  return {
    id: item.id,
    reference: item.reference ?? null,
    manufacturer: item.manufacturer ?? null,
    model_name: item.model_name ?? null,
  };
}

/**
 * Resumen de ficha para listados (p. ej. GET /my-requests).
 */
async function attachCatalogItemSummariesToChangeRequests(sb, rows) {
  if (!rows?.length) return rows || [];
  const itemsById = await fetchChangeRequestCatalogItemsById(sb, rows);
  return rows.map((r) => ({
    ...r,
    catalog_item_summary: toCatalogItemSummary(itemsById.get(r.catalog_item_id) ?? null),
  }));
}

/**
 * Añade resumen del ítem y lista de cambios respecto al estado actual (admin).
 */
async function enrichChangeRequestsForAdmin(sb, rows) {
  if (!rows?.length) return rows || [];
  const itemsById = await fetchChangeRequestCatalogItemsById(sb, rows);

  const brandIds = new Set();
  for (const r of rows) {
    const it = itemsById.get(r.catalog_item_id);
    if (it?.manufacturer_id) brandIds.add(String(it.manufacturer_id));
    const p = r.proposed_patch;
    if (p?.manufacturer_id) brandIds.add(String(p.manufacturer_id));
  }
  let brandNameById = new Map();
  if (brandIds.size) {
    const { data: brands } = await sb.from('slot_catalog_brands').select('id,name').in('id', [...brandIds]);
    brandNameById = new Map((brands || []).map((b) => [String(b.id), b.name]));
  }

  return rows.map((r) => {
    const item = itemsById.get(r.catalog_item_id) ?? null;
    const field_diffs = item
      ? computeCatalogChangeFieldDiffs(item, r.proposed_patch, brandNameById)
      : proposedPatchToFallbackDiffs(r.proposed_patch, brandNameById);
    return {
      ...r,
      catalog_item_summary: toCatalogItemSummary(item),
      field_diffs,
    };
  });
}

/**
 * Email y nombre público del usuario que envió la solicitud (requiere SUPABASE_SERVICE_ROLE_KEY).
 */
async function attachSubmitters(rows) {
  if (!rows?.length) return rows || [];
  const adminClient = getServiceClient();
  if (!adminClient) {
    return rows.map((r) => ({ ...r, submitter_email: null, submitter_name: null }));
  }
  const ids = [...new Set(rows.map((r) => r.submitted_by).filter(Boolean))];
  const userById = new Map();
  const pilotNames = await fetchPilotNames(adminClient, ids);
  await Promise.all(
    ids.map(async (uid) => {
      try {
        const { data, error } = await adminClient.auth.admin.getUserById(uid);
        if (!error && data?.user) userById.set(uid, data.user);
      } catch (err) {
        console.warn('[catalog] submitter email', uid, err.message);
      }
    }),
  );
  return rows.map((r) => ({
    ...r,
    submitter_email: userById.get(r.submitted_by)?.email || null,
    submitter_name: suggestedCreditName(pilotNames.get(r.submitted_by), userById.get(r.submitted_by)),
  }));
}

router.use(authMiddleware);

router.use((req, res, next) => {
  req.supabase = createUserScopedClient(req.headers.authorization);
  if (req.method !== 'GET') res.on('finish', markCatalogSearchStale);
  next();
});

/**
 * GET /stats — métricas de completitud y huecos (solo admin)
 */
router.get('/stats', adminGuard, adminCatalogServiceDb, async (req, res) => {
  try {
    const rows = await fetchAllSlotCatalogRowsForStats(req.supabase);
    const stats = computeCatalogDashboardStats(rows);
    res.json(stats);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/**
 * GET /search?q=&page=&limit=
 * Texto libre: referencia, marca y modelo, o fabricante + marca + modelo.
 * `partial` avisa de que ninguna ficha cumple todo lo escrito y van las más parecidas.
 */
router.get('/search', async (req, res) => {
  try {
    const q = String(req.query.q ?? '').trim();
    const page = Math.max(1, parseInt(String(req.query.page ?? '1'), 10) || 1);
    const limit = Math.min(
      SEARCH_MAX_LIMIT,
      Math.max(1, parseInt(String(req.query.limit ?? SEARCH_DEFAULT_LIMIT), 10) || SEARCH_DEFAULT_LIMIT),
    );
    if (!q) {
      return res.json({ items: [], total: 0, page, limit, totalPages: 0, partial: false });
    }
    const index = await getCatalogSearchIndex(req.supabase);
    const { hits, partial } = searchIndex(index, q);
    const ids = hits.slice((page - 1) * limit, page * limit).map((hit) => hit.doc.item.id);
    const items = await fetchRowsInOrder(req.supabase, SEARCH_SELECT, ids);
    res.json({
      items,
      total: hits.length,
      page,
      limit,
      totalPages: Math.ceil(hits.length / limit),
      partial,
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/**
 * GET /lookup-ean?code=&source=camera|manual|typed&surface=&scan_session_id=
 * Coincidencia exacta por GTIN. Si no hay ficha, registra el miss antes de responder.
 */
router.get('/lookup-ean', barcodeLookupLimiter, async (req, res) => {
  try {
    const parsed = parseGtin(req.query.code);
    if (!parsed) return res.json({ status: 'invalid', items: [] });
    const items = await findCatalogItemsByGtin(req.supabase, parsed);
    if (items.length === 0) {
      const source = normalizeEnum(req.query.source, SOURCES);
      const surface = normalizeEnum(req.query.surface, SURFACES);
      const scanSessionId = isUuid(String(req.query.scan_session_id ?? ''))
        ? String(req.query.scan_session_id)
        : null;
      await recordBarcodeMiss(getServiceClient(), {
        parsed,
        userId: req.user?.id || null,
        source,
        surface,
        scanSessionId,
      });
      return res.json({ status: 'none', items: [] });
    }
    return res.json({
      status: items.length === 1 ? 'single' : 'multiple',
      items,
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/**
 * GET /suggest-for-vehicle?manufacturer=&model=&reference=
 * Sugerencias para enlazar un coche del garaje mientras se escribe el formulario.
 * No es bloqueante: sin coincidencias se devuelve la lista vacía.
 */
router.get('/suggest-for-vehicle', async (req, res) => {
  try {
    const result = await suggestCatalogItemsForVehicle(req.supabase, {
      manufacturer: req.query.manufacturer,
      model: req.query.model,
      reference: req.query.reference,
    });
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/**
 * GET /my-requests — propuestas del usuario actual (admin en Fase 1 también puede consultar las suyas)
 */
router.get('/my-requests', async (req, res) => {
  try {
    const uid = req.user.id;
    const ownReadDb = getServiceClient() || req.supabase;
    const [chg, ins] = await Promise.all([
      ownReadDb
        .from('slot_catalog_change_requests')
        .select(
          'id, catalog_item_id, status, proposed_patch, created_at, reviewed_at, rejection_reason, applied_fields, rejected_fields',
        )
        .eq('submitted_by', uid)
        .order('created_at', { ascending: false })
        .limit(50),
      ownReadDb
        .from('slot_catalog_insert_requests')
        .select(
          'id, proposed_reference, proposed_manufacturer_id, proposed_model_name, proposed_vehicle_type, proposed_traction, proposed_motor_position, proposed_commercial_release_year, proposed_discontinued, proposed_upcoming_release, proposed_dorsal, proposed_limited_edition, proposed_limited_edition_total, status, created_at, reviewed_at, rejection_reason, created_catalog_item_id',
        )
        .eq('submitted_by', uid)
        .order('created_at', { ascending: false })
        .limit(50),
    ]);
    if (chg.error) return res.status(500).json({ error: chg.error.message });
    if (ins.error) return res.status(500).json({ error: ins.error.message });
    const changeRows = await attachCatalogItemSummariesToChangeRequests(req.supabase, chg.data ?? []);
    const insertRows = await enrichInsertRequestsWithBrandNames(ownReadDb, ins.data ?? []);
    res.json({
      change_requests: changeRows,
      insert_requests: insertRows,
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/**
 * GET /image-credit-name — nombre que proponemos al usuario como autor de su foto
 */
router.get('/image-credit-name', async (req, res) => {
  try {
    const names = await fetchPilotNames(getServiceClient() || req.supabase, [req.user.id]);
    res.json({ name: suggestedCreditName(names.get(req.user.id), req.user) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/**
 * GET /items/:catalogItemId/rating/mine
 */
router.get('/items/:catalogItemId/rating/mine', async (req, res) => {
  try {
    const { catalogItemId } = req.params;
    if (!isUuid(catalogItemId)) {
      return res.status(404).json({ error: 'Ítem no encontrado' });
    }
    const { data: row, error } = await req.supabase
      .from('slot_catalog_ratings')
      .select('rating')
      .eq('catalog_item_id', catalogItemId)
      .eq('user_id', req.user.id)
      .maybeSingle();
    if (error) return res.status(500).json({ error: error.message });
    res.json({ rating: row?.rating ?? null });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/**
 * PUT /items/:catalogItemId/rating — body { rating: 1..5 }
 */
router.put('/items/:catalogItemId/rating', catalogContributionsLimiter, async (req, res) => {
  try {
    const { catalogItemId } = req.params;
    if (!isUuid(catalogItemId)) {
      return res.status(404).json({ error: 'Ítem no encontrado' });
    }
    const rating = parseRatingBody(req.body?.rating);
    if (rating == null) {
      return res.status(400).json({ error: 'rating debe ser un entero entre 1 y 5' });
    }

    const { data: item, error: iErr } = await req.supabase
      .from('slot_catalog_items')
      .select('id')
      .eq('id', catalogItemId)
      .maybeSingle();
    if (iErr) return res.status(500).json({ error: iErr.message });
    if (!item) return res.status(404).json({ error: 'Ítem no encontrado' });

    const now = new Date().toISOString();
    const { data: existing } = await req.supabase
      .from('slot_catalog_ratings')
      .select('catalog_item_id')
      .eq('catalog_item_id', catalogItemId)
      .eq('user_id', req.user.id)
      .maybeSingle();

    let data;
    let error;
    if (existing) {
      ({ data, error } = await req.supabase
        .from('slot_catalog_ratings')
        .update({ rating, updated_at: now })
        .eq('catalog_item_id', catalogItemId)
        .eq('user_id', req.user.id)
        .select()
        .single());
    } else {
      ({ data, error } = await req.supabase
        .from('slot_catalog_ratings')
        .insert([
          {
            catalog_item_id: catalogItemId,
            user_id: req.user.id,
            rating,
            updated_at: now,
          },
        ])
        .select()
        .single());
    }

    if (error) return res.status(500).json({ error: error.message });
    res.json({ ok: true, rating: data.rating });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/**
 * DELETE /items/:catalogItemId/rating
 */
router.delete('/items/:catalogItemId/rating', catalogContributionsLimiter, async (req, res) => {
  try {
    const { catalogItemId } = req.params;
    if (!isUuid(catalogItemId)) {
      return res.status(404).json({ error: 'Ítem no encontrado' });
    }
    const { error } = await req.supabase
      .from('slot_catalog_ratings')
      .delete()
      .eq('catalog_item_id', catalogItemId)
      .eq('user_id', req.user.id);
    if (error) return res.status(500).json({ error: error.message });
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/**
 * GET /items — paginación
 */
router.get('/items', adminGuard, adminCatalogServiceDb, async (req, res) => {
  try {
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit || '20'), 10) || 20));
    const refFilter = String(req.query.reference ?? '').trim();
    const manufacturerId = String(req.query.manufacturer_id ?? '').trim();
    const mfgFilter = String(req.query.manufacturer ?? '').trim();
    /** Hueco de datos: campo concreto o `weighted` (falta algún campo ponderado). */
    const missing = String(req.query.missing ?? '').trim().toLowerCase();
    const aliasIds = refFilter
      ? await findCatalogItemIdsByAliasOrEan(req.supabase, refFilter, {
          limit: 80,
          manufacturerId: manufacturerId && isUuid(manufacturerId) ? manufacturerId : undefined,
        })
      : [];

    const buildCatalogItemsQuery = (opts = {}) => {
      const selectOpts =
        opts.head === true ? { count: 'exact', head: true } : { count: 'exact' };
      let q = req.supabase.from('slot_catalog_items_with_ratings').select('*', selectOpts);
      if (refFilter) {
        q = q.or(catalogReferenceOrClause(refFilter, aliasIds));
      }
      if (manufacturerId && isUuid(manufacturerId)) {
        q = q.eq('manufacturer_id', manufacturerId);
      } else if (mfgFilter) {
        const p = `%${escapeIlikePattern(mfgFilter)}%`;
        q = q.ilike('manufacturer', p);
      }
      q = applyCatalogItemsMissingFilter(q, missing);
      if (opts.head !== true) {
        q = q.order('reference', { ascending: true });
      }
      return q;
    };

    const { data, count, totalPages } = await fetchSupabaseRangePage(buildCatalogItemsQuery, {
      page,
      limit,
    });
    const items = await attachAliasesToCatalogItems(req.supabase, data || []);
    res.json({
      items,
      total: count,
      page,
      limit,
      totalPages,
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/**
 * GET /items/:id
 */
router.get('/items/:id', adminGuard, adminCatalogServiceDb, async (req, res) => {
  try {
    const { id } = req.params;
    const { data, error } = await req.supabase.from('slot_catalog_items_with_ratings').select('*').eq('id', id).maybeSingle();
    if (error) return res.status(500).json({ error: error.message });
    if (!data) return res.status(404).json({ error: 'Ítem no encontrado' });
    res.json(await attachAliasesToCatalogItems(req.supabase, data));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

const itemUpload = upload.fields([{ name: 'image', maxCount: 1 }]);

/**
 * POST /items
 */
router.post('/items', adminGuard, adminCatalogServiceDb, itemUpload, async (req, res) => {
  try {
    const reference = normalizeReference(req.body.reference);
    const model_name = String(req.body.model_name ?? '').trim();
    const manufacturer_id = await resolveManufacturerIdFromBody(req.body, null, req.supabase);
    const vehicle_type = parseOptionalVehicleType(req.body.vehicle_type);
    const traction = parseOptionalTraction(req.body.traction);
    const motor_position = parseOptionalMotorPosition(req.body.motor_position);
    const commercial_release_year = parseYearFromBody(
      req.body.commercial_release_year ?? req.body.commercial_release_date,
    );
    const discontinued = parseBodyBool(req.body.discontinued);
    const upcoming_release = parseBodyBool(req.body.upcoming_release);
    const dorsal = normCatalogDorsal(req.body.dorsal);
    let limited_edition = parseBodyBool(req.body.limited_edition);
    let limited_edition_total = parseCatalogLimitedEditionTotal(req.body.limited_edition_total);
    if (!limited_edition) limited_edition_total = null;

    const raceResultsParsed = parseOptionalAbsoluteHttpUrl(req.body.real_race_results_url);
    if (!raceResultsParsed.ok) return res.status(400).json({ error: raceResultsParsed.error });
    const racePhotosParsed = parseOptionalAbsoluteHttpUrl(req.body.real_race_photos_url);
    if (!racePhotosParsed.ok) return res.status(400).json({ error: racePhotosParsed.error });
    const techSpecsParsed = parseCatalogTechSpecsFromBody(req.body, null);
    if (!techSpecsParsed.ok) return res.status(400).json({ error: techSpecsParsed.error });
    const eanParsed = parseEanFromBody(req.body.ean);
    if (eanParsed.ok === false) return res.status(400).json({ error: eanParsed.error });
    const aliasesParsed = parseAliasesFromBody(req.body);
    if (!aliasesParsed.ok) return res.status(400).json({ error: aliasesParsed.error });
    if (
      aliasesParsed.provided &&
      aliasesParsed.aliases.some((a) => a.alias_reference === reference)
    ) {
      return res.status(400).json({ error: 'Un alias no puede coincidir con la referencia canónica' });
    }

    if (!reference || !manufacturer_id || !model_name) {
      return res.status(400).json({
        error: 'reference, manufacturer_id (o manufacturer) y model_name son obligatorios',
      });
    }

    let image_url = null;
    const img = req.files?.image?.[0];
    if (img) {
      try {
        image_url = await uploadCatalogImageBuffer(req.supabase, img.buffer, img.mimetype);
      } catch (e) {
        return res.status(400).json({ error: e.message || 'No se pudo procesar la imagen' });
      }
    }

    const { data: insRow, error } = await req.supabase
      .from('slot_catalog_items')
      .insert([
        {
          reference,
          manufacturer_id,
          model_name,
          vehicle_type,
          traction,
          motor_position,
          commercial_release_year,
          discontinued,
          upcoming_release,
          dorsal,
          limited_edition,
          limited_edition_total,
          real_race_results_url: raceResultsParsed.value,
          real_race_photos_url: racePhotosParsed.value,
          ...techSpecsParsed.specs,
          ean: eanParsed.provided ? eanParsed.value : null,
          image_url,
          ...catalogCarIdentityColumns(model_name),
          updated_at: new Date().toISOString(),
        },
      ])
      .select('id')
      .single();

    if (error) {
      if (error.code === '23505') {
        return res.status(409).json({ error: 'Ya existe un ítem con esa referencia y marca' });
      }
      return res.status(500).json({ error: error.message });
    }
    if (aliasesParsed.provided) {
      const aliasWrite = await replaceCatalogItemAliases(req.supabase, insRow.id, aliasesParsed.aliases);
      const mapped = mapAliasWriteError(aliasWrite.error);
      if (mapped) return res.status(mapped.status).json({ error: mapped.error });
    }
    const { data: full } = await req.supabase
      .from('slot_catalog_items_with_ratings')
      .select('*')
      .eq('id', insRow.id)
      .maybeSingle();
    res.status(201).json(await attachAliasesToCatalogItems(req.supabase, full || insRow));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/**
 * PUT /items/:id — actualizar ficha; clear_image=true quita la foto y borra el objeto
 */
router.put('/items/:id', adminGuard, adminCatalogServiceDb, itemUpload, async (req, res) => {
  try {
    const { id } = req.params;
    const { data: existing, error: exErr } = await req.supabase.from('slot_catalog_items').select('*').eq('id', id).maybeSingle();
    if (exErr) return res.status(500).json({ error: exErr.message });
    if (!existing) return res.status(404).json({ error: 'Ítem no encontrado' });

    const reference = req.body.reference != null ? normalizeReference(req.body.reference) : existing.reference;
    const manufacturer_id = await resolveManufacturerIdFromBody(req.body, existing.manufacturer_id, req.supabase);
    const model_name = req.body.model_name != null ? String(req.body.model_name).trim() : existing.model_name;
    const vehicle_type =
      req.body.vehicle_type !== undefined
        ? parseOptionalVehicleType(req.body.vehicle_type)
        : existing.vehicle_type;
    const commercial_release_year =
      req.body.commercial_release_year !== undefined || req.body.commercial_release_date !== undefined
        ? parseYearFromBody(req.body.commercial_release_year ?? req.body.commercial_release_date)
        : existing.commercial_release_year;
    const traction =
      req.body.traction !== undefined ? parseOptionalTraction(req.body.traction) : existing.traction;
    const motor_position =
      req.body.motor_position !== undefined
        ? parseOptionalMotorPosition(req.body.motor_position)
        : existing.motor_position;
    const discontinued =
      req.body.discontinued !== undefined
        ? parseBodyBool(req.body.discontinued)
        : Boolean(existing.discontinued);
    const upcoming_release =
      req.body.upcoming_release !== undefined
        ? parseBodyBool(req.body.upcoming_release)
        : Boolean(existing.upcoming_release);
    const dorsal =
      req.body.dorsal !== undefined ? normCatalogDorsal(req.body.dorsal) : normCatalogDorsal(existing.dorsal);
    let limited_edition =
      req.body.limited_edition !== undefined
        ? parseBodyBool(req.body.limited_edition)
        : Boolean(existing.limited_edition);
    let limited_edition_total =
      req.body.limited_edition_total !== undefined
        ? parseCatalogLimitedEditionTotal(req.body.limited_edition_total)
        : parseCatalogLimitedEditionTotal(existing.limited_edition_total);
    if (!limited_edition) limited_edition_total = null;

    let real_race_results_url = existing.real_race_results_url;
    if (req.body.real_race_results_url !== undefined) {
      const p = parseOptionalAbsoluteHttpUrl(req.body.real_race_results_url);
      if (!p.ok) return res.status(400).json({ error: p.error });
      real_race_results_url = p.value;
    }
    let real_race_photos_url = existing.real_race_photos_url;
    if (req.body.real_race_photos_url !== undefined) {
      const p = parseOptionalAbsoluteHttpUrl(req.body.real_race_photos_url);
      if (!p.ok) return res.status(400).json({ error: p.error });
      real_race_photos_url = p.value;
    }
    const techSpecsParsed = parseCatalogTechSpecsFromBody(req.body, existing);
    if (!techSpecsParsed.ok) return res.status(400).json({ error: techSpecsParsed.error });
    let ean = existing.ean ?? null;
    if (req.body.ean !== undefined) {
      const eanParsed = parseEanFromBody(req.body.ean);
      if (eanParsed.ok === false) return res.status(400).json({ error: eanParsed.error });
      ean = eanParsed.value;
    }
    const aliasesParsed = parseAliasesFromBody(req.body);
    if (!aliasesParsed.ok) return res.status(400).json({ error: aliasesParsed.error });
    if (
      aliasesParsed.provided &&
      aliasesParsed.aliases.some((a) => a.alias_reference === reference)
    ) {
      return res.status(400).json({ error: 'Un alias no puede coincidir con la referencia canónica' });
    }

    let image_url = existing.image_url;
    const clearImage = parseBodyBool(req.body.clear_image);
    if (clearImage) {
      if (existing.image_url) {
        const { error: rmErr } = await removeCatalogObjectByPublicUrl(req.supabase, existing.image_url);
        if (rmErr) console.warn('[catalog] clear image', rmErr.message);
      }
      image_url = null;
    }
    const img = req.files?.image?.[0];
    if (img) {
      try {
        if (existing.image_url && !clearImage) {
          await removeCatalogObjectByPublicUrl(req.supabase, existing.image_url);
        }
        image_url = await uploadCatalogImageBuffer(req.supabase, img.buffer, img.mimetype);
      } catch (e) {
        return res.status(400).json({ error: e.message || 'No se pudo procesar la imagen' });
      }
    }

    if (!manufacturer_id) {
      return res.status(400).json({ error: 'manufacturer_id inválido o marca no encontrada' });
    }

    const { error } = await req.supabase
      .from('slot_catalog_items')
      .update({
        reference,
        manufacturer_id,
        model_name,
        vehicle_type,
        traction,
        motor_position,
        commercial_release_year,
        discontinued,
        upcoming_release,
        dorsal,
        limited_edition,
        limited_edition_total,
        real_race_results_url,
        real_race_photos_url,
        ...techSpecsParsed.specs,
        ean,
        image_url,
        ...catalogCarIdentityColumns(model_name, existing.car_identity_source),
        updated_at: new Date().toISOString(),
      })
      .eq('id', id);

    if (error) {
      if (error.code === '23505') {
        return res.status(409).json({ error: 'Ya existe un ítem con esa referencia y marca' });
      }
      return res.status(500).json({ error: error.message });
    }
    if (aliasesParsed.provided) {
      const aliasWrite = await replaceCatalogItemAliases(req.supabase, id, aliasesParsed.aliases);
      const mapped = mapAliasWriteError(aliasWrite.error);
      if (mapped) return res.status(mapped.status).json({ error: mapped.error });
    }
    const { data: full } = await req.supabase.from('slot_catalog_items_with_ratings').select('*').eq('id', id).maybeSingle();
    res.json(await attachAliasesToCatalogItems(req.supabase, full));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/**
 * DELETE /items/:id/image — quita la foto del ítem y borra el objeto en storage
 */
router.delete('/items/:id/image', adminGuard, adminCatalogServiceDb, async (req, res) => {
  try {
    const { id } = req.params;
    const { data: existing, error: exErr } = await req.supabase
      .from('slot_catalog_items')
      .select('id, image_url')
      .eq('id', id)
      .maybeSingle();
    if (exErr) return res.status(500).json({ error: exErr.message });
    if (!existing) return res.status(404).json({ error: 'Ítem no encontrado' });
    if (!existing.image_url || String(existing.image_url).trim() === '') {
      return res.status(404).json({ error: 'Este ítem no tiene imagen' });
    }

    const { error: rmErr } = await removeCatalogObjectByPublicUrl(req.supabase, existing.image_url);
    if (rmErr) console.warn('[catalog] delete image', rmErr.message);

    const { error } = await req.supabase
      .from('slot_catalog_items')
      .update({ image_url: null, updated_at: new Date().toISOString() })
      .eq('id', id);
    if (error) return res.status(500).json({ error: error.message });

    const { data: full } = await req.supabase
      .from('slot_catalog_items_with_ratings')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    res.json((full && (await attachAliasesToCatalogItems(req.supabase, full))) || { ok: true, image_url: null });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/**
 * DELETE /items/:id
 */
router.delete('/items/:id', adminGuard, adminCatalogServiceDb, async (req, res) => {
  try {
    const { id } = req.params;
    const { data: existing, error: exErr } = await req.supabase.from('slot_catalog_items').select('image_url').eq('id', id).maybeSingle();
    if (exErr) return res.status(500).json({ error: exErr.message });
    if (!existing) return res.status(404).json({ error: 'Ítem no encontrado' });

    if (existing.image_url) {
      const { error: rmErr } = await removeCatalogObjectByPublicUrl(req.supabase, existing.image_url);
      if (rmErr) console.warn('[catalog] remove image', rmErr.message);
    }

    const { error } = await req.supabase.from('slot_catalog_items').delete().eq('id', id);
    if (error) return res.status(500).json({ error: error.message });
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

const changeUpload = upload.fields([{ name: 'image', maxCount: 1 }]);

/**
 * POST /items/:catalogItemId/change-requests
 */
router.post('/items/:catalogItemId/change-requests', catalogContributionsLimiter, changeUpload, async (req, res) => {
  try {
    const { catalogItemId } = req.params;
    const { data: item, error: iErr } = await req.supabase.from('slot_catalog_items').select('*').eq('id', catalogItemId).maybeSingle();
    if (iErr) return res.status(500).json({ error: iErr.message });
    if (!item) return res.status(404).json({ error: 'Ítem no encontrado' });

    let proposed_manufacturer_id = item.manufacturer_id;
    if (req.body.manufacturer_id != null && String(req.body.manufacturer_id).trim() !== '') {
      proposed_manufacturer_id = String(req.body.manufacturer_id).trim();
    } else if (req.body.manufacturer != null && String(req.body.manufacturer).trim() !== '') {
      const fid = await findBrandIdByName(req.supabase, req.body.manufacturer);
      if (fid) proposed_manufacturer_id = fid;
    }

    let prResults = item.real_race_results_url ?? null;
    if (req.body.real_race_results_url !== undefined) {
      const p = parseOptionalAbsoluteHttpUrl(req.body.real_race_results_url);
      if (!p.ok) return res.status(400).json({ error: p.error });
      prResults = p.value;
    }
    let prPhotos = item.real_race_photos_url ?? null;
    if (req.body.real_race_photos_url !== undefined) {
      const p = parseOptionalAbsoluteHttpUrl(req.body.real_race_photos_url);
      if (!p.ok) return res.status(400).json({ error: p.error });
      prPhotos = p.value;
    }

    const proposed_patch = {
      manufacturer_id: proposed_manufacturer_id,
      model_name: req.body.model_name != null ? String(req.body.model_name).trim() : item.model_name,
      vehicle_type:
        req.body.vehicle_type !== undefined
          ? parseOptionalVehicleType(req.body.vehicle_type)
          : item.vehicle_type,
      traction: req.body.traction !== undefined ? parseOptionalTraction(req.body.traction) : item.traction,
      motor_position:
        req.body.motor_position !== undefined
          ? parseOptionalMotorPosition(req.body.motor_position)
          : item.motor_position,
      commercial_release_year:
        req.body.commercial_release_year !== undefined || req.body.commercial_release_date !== undefined
          ? parseYearFromBody(req.body.commercial_release_year ?? req.body.commercial_release_date)
          : item.commercial_release_year,
      discontinued:
        req.body.discontinued !== undefined ? parseBodyBool(req.body.discontinued) : Boolean(item.discontinued),
      upcoming_release:
        req.body.upcoming_release !== undefined
          ? parseBodyBool(req.body.upcoming_release)
          : Boolean(item.upcoming_release),
      dorsal:
        req.body.dorsal !== undefined ? normCatalogDorsal(req.body.dorsal) : normCatalogDorsal(item.dorsal),
      limited_edition:
        req.body.limited_edition !== undefined
          ? parseBodyBool(req.body.limited_edition)
          : Boolean(item.limited_edition),
      limited_edition_total: (() => {
        let le =
          req.body.limited_edition !== undefined
            ? parseBodyBool(req.body.limited_edition)
            : Boolean(item.limited_edition);
        let lt =
          req.body.limited_edition_total !== undefined
            ? parseCatalogLimitedEditionTotal(req.body.limited_edition_total)
            : parseCatalogLimitedEditionTotal(item.limited_edition_total);
        if (!le) lt = null;
        return lt;
      })(),
      real_race_results_url: prResults,
      real_race_photos_url: prPhotos,
      image_url: item.image_url,
    };

    const techSpecsParsed = parseCatalogTechSpecsFromBody(req.body, item);
    if (!techSpecsParsed.ok) return res.status(400).json({ error: techSpecsParsed.error });
    Object.assign(proposed_patch, techSpecsParsed.specs);

    const img = req.files?.image?.[0];
    const credit = parseCreditName(img ? req.body.image_credit_name : null);
    if (!credit.ok) return res.status(400).json({ error: credit.error });
    if (img) {
      try {
        proposed_patch.image_url = await uploadCatalogImageBuffer(req.supabase, img.buffer, img.mimetype);
      } catch (e) {
        return res.status(400).json({ error: e.message || 'No se pudo procesar la imagen' });
      }
    }

    // RLS de slot_catalog_change_requests rechaza el JWT si no hay policy de INSERT
    // (mismo caso que slot_catalog_insert_requests). service_role la salta.
    const writeDb = getServiceClient() || req.supabase;
    const { data, error } = await writeDb
      .from('slot_catalog_change_requests')
      .insert([
        {
          catalog_item_id: catalogItemId,
          proposed_patch,
          submitted_by: req.user.id,
          status: 'pending',
          ...(credit.name ? { image_credit_name: credit.name } : {}),
        },
      ])
      .select()
      .single();

    if (error) {
      if (error.code === '23505') {
        return res.status(409).json({
          error: 'Ya tienes una solicitud de cambio pendiente para este ítem. Espera a que el equipo la revise.',
        });
      }
      return res.status(500).json({ error: error.message });
    }
    res.status(201).json(data);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/**
 * GET /change-requests?status=pending
 */
router.get('/change-requests', adminGuard, adminCatalogServiceDb, async (req, res) => {
  try {
    const status = String(req.query.status || 'pending').toLowerCase();
    const ok = ['pending', 'approved', 'rejected', 'partially_approved', 'all'];
    const st = ok.includes(status) ? status : 'pending';
    let q = req.supabase
      .from('slot_catalog_change_requests')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200);
    if (st !== 'all') q = q.eq('status', st);
    const { data, error } = await q;
    if (error) return res.status(500).json({ error: error.message });
    const enriched = await enrichChangeRequestsForAdmin(req.supabase, data ?? []);
    const withEmail = await attachSubmitters(enriched);
    res.json({ requests: withEmail });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/**
 * POST /change-requests/:requestId/approve
 * Body opcional: { fields: string[] } — subconjunto de claves de proposed_patch a aplicar.
 * Sin `fields` se aplica toda la propuesta (mismo resultado que antes).
 * `image_credit_name`: autor que saldrá bajo la foto; vacío, sin autor. Si no llega, el de la propuesta.
 */
router.post('/change-requests/:requestId/approve', adminGuard, adminCatalogServiceDb, async (req, res) => {
  try {
    const { requestId } = req.params;
    const { data: row, error: rErr } = await req.supabase
      .from('slot_catalog_change_requests')
      .select('*')
      .eq('id', requestId)
      .maybeSingle();
    if (rErr) return res.status(500).json({ error: rErr.message });
    if (!row || row.status !== 'pending') {
      return res.status(400).json({ error: 'Solicitud no válida o ya procesada' });
    }

    const patch = row.proposed_patch || {};
    const parsedFields = parseApprovedFieldsFromBody(req.body, patch);
    if (!parsedFields.ok) {
      return res.status(400).json({ error: parsedFields.error });
    }

    const credit = parseCreditName(req.body?.image_credit_name ?? row.image_credit_name);
    if (!credit.ok) return res.status(400).json({ error: credit.error });

    const { data: item, error: iErr } = await req.supabase.from('slot_catalog_items').select('*').eq('id', row.catalog_item_id).maybeSingle();
    if (iErr) return res.status(500).json({ error: iErr.message });
    if (!item) return res.status(404).json({ error: 'Ítem de catálogo no encontrado' });

    const diffs = computeCatalogChangeFieldDiffs(item, patch, new Map());
    const outcome = computeReviewOutcome({
      proposalDiffFields: diffs.map((d) => d.field),
      approvedFields: parsedFields.fields,
      all: parsedFields.all,
    });
    const approvedSet = parsedFields.all ? null : new Set(parsedFields.fields);
    const applyImage =
      parsedFields.all || (approvedSet && approvedSet.has('image_url'));

    if (applyImage && patch.image_url && item.image_url && patch.image_url !== item.image_url) {
      const { error: rmErr } = await removeCatalogObjectByPublicUrl(req.supabase, item.image_url);
      if (rmErr) console.warn('[catalog] remove old image', rmErr.message);
    }
    if (
      !applyImage &&
      patch.image_url &&
      patch.image_url !== item.image_url
    ) {
      const { error: rmErr } = await removeCatalogObjectByPublicUrl(req.supabase, patch.image_url);
      if (rmErr) console.warn('[catalog] remove unused proposed image', rmErr.message);
    }

    const { error: upErr } = await req.supabase
      .from('slot_catalog_items')
      .update(buildCatalogItemUpdateFromApprovedPatch(item, patch, approvedSet))
      .eq('id', row.catalog_item_id);

    if (upErr) return res.status(500).json({ error: upErr.message });

    let creditErr = null;
    if (credit.name && applyImage && patch.image_url && patch.image_url !== item.image_url) {
      creditErr = await saveImageCredit(req.supabase, {
        catalogItemId: row.catalog_item_id,
        imageUrl: patch.image_url,
        userId: row.submitted_by,
        name: credit.name,
      });
    }

    const { error: finErr } = await req.supabase
      .from('slot_catalog_change_requests')
      .update({
        status: outcome.status,
        reviewed_by: req.user.id,
        reviewed_at: new Date().toISOString(),
        applied_fields: outcome.applied_fields,
        rejected_fields: outcome.rejected_fields,
      })
      .eq('id', requestId);

    if (finErr) return res.status(500).json({ error: finErr.message });
    res.json({
      ok: true,
      status: outcome.status,
      applied_fields: outcome.applied_fields,
      rejected_fields: outcome.rejected_fields,
      ...(creditErr ? { image_credit_error: creditErr.message } : {}),
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/**
 * POST /change-requests/:requestId/reject
 */
router.post('/change-requests/:requestId/reject', adminGuard, adminCatalogServiceDb, async (req, res) => {
  try {
    const { requestId } = req.params;
    const reason = req.body?.reason != null ? String(req.body.reason).slice(0, 2000) : null;
    const { data: row, error: rErr } = await req.supabase
      .from('slot_catalog_change_requests')
      .select('*')
      .eq('id', requestId)
      .maybeSingle();
    if (rErr) return res.status(500).json({ error: rErr.message });
    if (!row || row.status !== 'pending') {
      return res.status(400).json({ error: 'Solicitud no válida o ya procesada' });
    }

    const patch = row.proposed_patch || {};
    let rejectedFields = Object.keys(patch);
    const { data: item } = await req.supabase
      .from('slot_catalog_items')
      .select('*')
      .eq('id', row.catalog_item_id)
      .maybeSingle();
    if (item) {
      rejectedFields = computeCatalogChangeFieldDiffs(item, patch, new Map()).map((d) => d.field);
    }

    const { error } = await req.supabase
      .from('slot_catalog_change_requests')
      .update({
        status: 'rejected',
        reviewed_by: req.user.id,
        reviewed_at: new Date().toISOString(),
        rejection_reason: reason,
        applied_fields: [],
        rejected_fields: rejectedFields,
      })
      .eq('id', requestId);

    if (error) return res.status(500).json({ error: error.message });
    res.json({ ok: true, status: 'rejected', applied_fields: [], rejected_fields: rejectedFields });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

const insertUpload = upload.fields([{ name: 'image', maxCount: 1 }]);

/**
 * POST /insert-requests
 */
router.post('/insert-requests', catalogContributionsLimiter, insertUpload, async (req, res) => {
  try {
    const proposed_reference = normalizeReference(req.body.proposed_reference ?? req.body.reference);
    const proposed_model_name = String(req.body.proposed_model_name ?? req.body.model_name ?? '').trim();
    const proposed_manufacturer_id = await resolveManufacturerIdFromBody(
      {
        manufacturer_id: req.body.proposed_manufacturer_id ?? req.body.manufacturer_id,
        manufacturer: req.body.proposed_manufacturer ?? req.body.manufacturer,
      },
      null,
      req.supabase,
    );
    const proposed_vehicle_type = parseOptionalVehicleType(
      req.body.proposed_vehicle_type ?? req.body.vehicle_type,
    );
    const proposed_traction = parseOptionalTraction(
      req.body.proposed_traction ?? req.body.traction,
    );
    const proposed_motor_position = parseOptionalMotorPosition(
      req.body.proposed_motor_position ?? req.body.motor_position,
    );
    const proposed_commercial_release_year = parseYearFromBody(
      req.body.proposed_commercial_release_year ??
        req.body.proposed_commercial_release_date ??
        req.body.commercial_release_date,
    );
    const proposed_discontinued = parseBodyBool(req.body.proposed_discontinued ?? req.body.discontinued);
    const proposed_upcoming_release = parseBodyBool(
      req.body.proposed_upcoming_release ?? req.body.upcoming_release,
    );
    const proposed_dorsal = normCatalogDorsal(req.body.proposed_dorsal ?? req.body.dorsal);
    let proposed_limited_edition = parseBodyBool(
      req.body.proposed_limited_edition ?? req.body.limited_edition,
    );
    let proposed_limited_edition_total = parseCatalogLimitedEditionTotal(
      req.body.proposed_limited_edition_total ?? req.body.limited_edition_total,
    );
    if (!proposed_limited_edition) proposed_limited_edition_total = null;

    if (!proposed_reference || !proposed_manufacturer_id || !proposed_model_name) {
      return res.status(400).json({
        error: 'reference, proposed_manufacturer_id (o marca por nombre) y model_name son obligatorios',
      });
    }

    // service_role: el alta no depende de que el JWT supere RLS en
    // slot_catalog_insert_requests (si no hay policy de INSERT, PostgREST
    // responde "new row violates row-level security policy").
    const writeDb = getServiceClient() || req.supabase;

    const { data: existingItem } = await writeDb
      .from('slot_catalog_items')
      .select('id')
      .eq('reference', proposed_reference)
      .eq('manufacturer_id', proposed_manufacturer_id)
      .maybeSingle();
    if (existingItem) {
      return res.status(409).json({
        error: 'Ya existe un ítem en el catálogo con esa referencia y marca. No es necesario proponer un alta.',
      });
    }

    let proposed_image_url = null;
    const img = req.files?.image?.[0];
    const credit = parseCreditName(img ? req.body.image_credit_name : null);
    if (!credit.ok) return res.status(400).json({ error: credit.error });
    if (img) {
      try {
        proposed_image_url = await uploadCatalogImageBuffer(writeDb, img.buffer, img.mimetype);
      } catch (e) {
        return res.status(400).json({ error: e.message || 'No se pudo procesar la imagen' });
      }
    }

    const { data: insRow, error } = await writeDb
      .from('slot_catalog_insert_requests')
      .insert([
        {
          proposed_reference,
          proposed_manufacturer_id,
          proposed_model_name,
          proposed_vehicle_type,
          proposed_traction,
          proposed_motor_position,
          proposed_commercial_release_year,
          proposed_discontinued,
          proposed_upcoming_release,
          proposed_dorsal,
          proposed_limited_edition,
          proposed_limited_edition_total,
          proposed_image_url,
          submitted_by: req.user.id,
          status: 'pending',
          ...(credit.name ? { image_credit_name: credit.name } : {}),
        },
      ])
      .select()
      .single();

    if (error) {
      if (error.code === '23505') {
        return res.status(409).json({
          error:
            'Ya tienes una solicitud de alta pendiente para esa referencia y marca. Espera a que el equipo la revise.',
        });
      }
      return res.status(500).json({ error: error.message });
    }
    const enriched = await enrichInsertRequestsWithBrandNames(writeDb, [insRow]);
    res.status(201).json(enriched[0] || insRow);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/**
 * GET /insert-requests?status=
 */
router.get('/insert-requests', adminGuard, adminCatalogServiceDb, async (req, res) => {
  try {
    const status = String(req.query.status || 'pending').toLowerCase();
    const ok = ['pending', 'approved', 'rejected', 'all'];
    const st = ok.includes(status) ? status : 'pending';
    let q = req.supabase.from('slot_catalog_insert_requests').select('*').order('created_at', { ascending: false }).limit(200);
    if (st !== 'all') q = q.eq('status', st);
    const { data, error } = await q;
    if (error) return res.status(500).json({ error: error.message });
    const rows = await enrichInsertRequestsWithBrandNames(req.supabase, data ?? []);
    const withEmail = await attachSubmitters(rows);
    res.json({ requests: withEmail });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/**
 * POST /insert-requests/:requestId/approve
 */
router.post('/insert-requests/:requestId/approve', adminGuard, adminCatalogServiceDb, async (req, res) => {
  try {
    const { requestId } = req.params;
    const { data: row, error: rErr } = await req.supabase
      .from('slot_catalog_insert_requests')
      .select('*')
      .eq('id', requestId)
      .maybeSingle();
    if (rErr) return res.status(500).json({ error: rErr.message });
    if (!row || row.status !== 'pending') {
      return res.status(400).json({ error: 'Solicitud no válida o ya procesada' });
    }

    const credit = parseCreditName(req.body?.image_credit_name ?? row.image_credit_name);
    if (!credit.ok) return res.status(400).json({ error: credit.error });

    const { data: created, error: cErr } = await req.supabase
      .from('slot_catalog_items')
      .insert([
        {
          reference: normalizeReference(row.proposed_reference),
          manufacturer_id: row.proposed_manufacturer_id,
          model_name: row.proposed_model_name,
          vehicle_type: row.proposed_vehicle_type ?? null,
          traction: row.proposed_traction ?? null,
          motor_position: row.proposed_motor_position ?? null,
          commercial_release_year: row.proposed_commercial_release_year ?? null,
          discontinued: Boolean(row.proposed_discontinued),
          upcoming_release: Boolean(row.proposed_upcoming_release),
          dorsal: normCatalogDorsal(row.proposed_dorsal),
          limited_edition: Boolean(row.proposed_limited_edition),
          limited_edition_total: (() => {
            const le = Boolean(row.proposed_limited_edition);
            const lt = parseCatalogLimitedEditionTotal(row.proposed_limited_edition_total);
            return le ? lt : null;
          })(),
          image_url: row.proposed_image_url,
          ...catalogCarIdentityColumns(row.proposed_model_name),
          updated_at: new Date().toISOString(),
        },
      ])
      .select()
      .single();

    if (cErr) {
      if (cErr.code === '23505') {
        return res.status(409).json({ error: 'Ya existe un ítem con esa referencia y marca en el catálogo' });
      }
      return res.status(500).json({ error: cErr.message });
    }

    let creditErr = null;
    if (credit.name && row.proposed_image_url) {
      creditErr = await saveImageCredit(req.supabase, {
        catalogItemId: created.id,
        imageUrl: row.proposed_image_url,
        userId: row.submitted_by,
        name: credit.name,
      });
    }

    const { error: uErr } = await req.supabase
      .from('slot_catalog_insert_requests')
      .update({
        status: 'approved',
        reviewed_by: req.user.id,
        reviewed_at: new Date().toISOString(),
        created_catalog_item_id: created.id,
      })
      .eq('id', requestId);

    if (uErr) return res.status(500).json({ error: uErr.message });
    res.json({
      ok: true,
      catalog_item: created,
      ...(creditErr ? { image_credit_error: creditErr.message } : {}),
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/**
 * POST /insert-requests/:requestId/reject
 */
router.post('/insert-requests/:requestId/reject', adminGuard, adminCatalogServiceDb, async (req, res) => {
  try {
    const { requestId } = req.params;
    const reason = req.body?.reason != null ? String(req.body.reason).slice(0, 2000) : null;
    const { data: row, error: rErr } = await req.supabase
      .from('slot_catalog_insert_requests')
      .select('*')
      .eq('id', requestId)
      .maybeSingle();
    if (rErr) return res.status(500).json({ error: rErr.message });
    if (!row || row.status !== 'pending') {
      return res.status(400).json({ error: 'Solicitud no válida o ya procesada' });
    }

    const { error } = await req.supabase
      .from('slot_catalog_insert_requests')
      .update({
        status: 'rejected',
        reviewed_by: req.user.id,
        reviewed_at: new Date().toISOString(),
        rejection_reason: reason,
      })
      .eq('id', requestId);

    if (error) return res.status(500).json({ error: error.message });
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/**
 * @param {Record<string, unknown>[]} rows
 * @param {string} duplicateMode
 * @param {(current: number, total: number) => void} [onProgress] current = filas ya procesadas
 */
async function runCatalogImportRows(rows, duplicateMode, onProgress, sb) {
  const inserted = [];
  const updated = [];
  const skipped = [];
  const errors = [];
  const total = rows.length;
  if (onProgress) onProgress(0, total);

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const rowNum = i + 2;
    const ref = normalizeReference(r.reference ?? r.Reference ?? r.REFERENCIA ?? r.ref);
    const manufacturerRaw = normalizeManufacturer(r.manufacturer ?? r.Marca ?? r.fabricante ?? '');
    const manufacturer_id = await findBrandIdByName(sb, manufacturerRaw);
    const model_name = String(r.model_name ?? r.model ?? r.nombre ?? r.Nombre ?? '').trim();
    const vehicle_type = parseOptionalVehicleType(
      r.vehicle_type ?? r.tipo ?? r.type ?? r.Tipo ?? '',
    );
    const traction = parseOptionalTraction(
      r.traction ?? r.tracción ?? r.Tracción ?? r.traccion ?? '',
    );
    const motor_position = parseMotorPositionFromImportCell(
      r.motor_position ?? r.posicion_motor ?? r.posición_motor ?? r.motor ?? '',
    );
    const commercial_release_year = parseYearFromImportCell(
      r.commercial_release_year ??
        r.commercial_release_date ??
        r.fecha ??
        r.release_date ??
        r.año ??
        r.year ??
        '',
    );
    const discontinued = parseOptionalBoolFromImportCell(
      r.discontinued ?? r.descatalogado ?? r.Descatalogado ?? '',
    );
    const upcoming_release = parseOptionalBoolFromImportCell(
      r.upcoming_release ?? r.proximo_lanzamiento ?? r['próximo_lanzamiento'] ?? r.próximo_lanzamiento ?? '',
    );
    const dorsal = normCatalogDorsal(
      catalogImportPick(r, ['dorsal', 'numero_dorsal', 'nº_dorsal', 'Numero dorsal', 'Dorsal']),
    );
    const leRaw = catalogImportPick(r, [
      'limited_edition',
      'edicion_limitada',
      'edición_limitada',
      'Edición limitada',
      'Edicion limitada',
    ]);
    let limited_edition = leRaw !== undefined ? parseOptionalBoolFromImportCell(leRaw) : false;
    const ltRaw = catalogImportPick(r, [
      'limited_edition_total',
      'tirada',
      'unidades_comercializadas',
      'Unidades comercializadas',
      'tirada_total',
    ]);
    let limited_edition_total = limited_edition ? parseCatalogLimitedEditionTotal(ltRaw) : null;
    const eanCellRaw = r.ean ?? r.EAN ?? r.barcode ?? r.Barcode ?? r.ean13;
    const hasEanCell = eanCellRaw != null && String(eanCellRaw).trim() !== '';
    const eanNorm = hasEanCell ? normalizeEan(eanCellRaw) : null;
    if (eanNorm && typeof eanNorm === 'object' && eanNorm.invalid) {
      errors.push({ row: rowNum, message: eanNorm.message });
      if (onProgress) onProgress(i + 1, total);
      continue;
    }
    const aliasesParsed = parseImportAliases(r);
    if (!aliasesParsed.ok) {
      errors.push({ row: rowNum, message: aliasesParsed.error });
      if (onProgress) onProgress(i + 1, total);
      continue;
    }

    if (!ref || !manufacturerRaw || !model_name) {
      errors.push({ row: rowNum, message: 'Faltan reference, manufacturer o model_name' });
      if (onProgress) onProgress(i + 1, total);
      continue;
    }

    if (!manufacturer_id) {
      errors.push({
        row: rowNum,
        message: `Marca no registrada en el catálogo: "${manufacturerRaw}". Créala en Marcas o usa el nombre exacto.`,
      });
      if (onProgress) onProgress(i + 1, total);
      continue;
    }

    const existingId = await findCatalogItemIdByReferenceOrAlias(sb, ref, manufacturer_id);
    let existing = null;
    if (existingId) {
      const { data: existingRow } = await sb
        .from('slot_catalog_items')
        .select('id, car_identity_source')
        .eq('id', existingId)
        .maybeSingle();
      existing = existingRow || { id: existingId };
    }

    if (existing) {
      if (duplicateMode === 'skip') {
        skipped.push(ref);
        if (onProgress) onProgress(i + 1, total);
        continue;
      }
      if (duplicateMode === 'fail') {
        errors.push({ row: rowNum, message: `Referencia y marca duplicadas: ${ref} / ${manufacturerRaw}` });
        if (onProgress) onProgress(i + 1, total);
        continue;
      }
      const { error: upErr } = await sb
        .from('slot_catalog_items')
        .update({
          manufacturer_id,
          model_name,
          vehicle_type,
          traction,
          motor_position,
          commercial_release_year,
          discontinued,
          upcoming_release,
          dorsal,
          limited_edition,
          limited_edition_total,
          ...catalogCarIdentityColumns(model_name, existing.car_identity_source),
          ...(hasEanCell ? { ean: eanNorm || null } : {}),
          updated_at: new Date().toISOString(),
        })
        .eq('id', existing.id);
      if (upErr) errors.push({ row: rowNum, message: upErr.message });
      else {
        if (aliasesParsed.aliases.length) {
          const aliasWrite = await upsertCatalogItemAliases(sb, existing.id, aliasesParsed.aliases);
          if (aliasWrite.error) {
            errors.push({ row: rowNum, message: aliasWrite.error.message });
            if (onProgress) onProgress(i + 1, total);
            continue;
          }
        }
        updated.push(ref);
      }
      if (onProgress) onProgress(i + 1, total);
      continue;
    }

    const { data: ins, error: insErr } = await sb
      .from('slot_catalog_items')
      .insert([
        {
          reference: ref,
          manufacturer_id,
          model_name,
          vehicle_type,
          traction,
          motor_position,
          commercial_release_year,
          discontinued,
          upcoming_release,
          dorsal,
          limited_edition,
          limited_edition_total,
          ...catalogCarIdentityColumns(model_name),
          ...(hasEanCell ? { ean: eanNorm || null } : {}),
          updated_at: new Date().toISOString(),
        },
      ])
      .select('id')
      .single();

    if (insErr) {
      errors.push({ row: rowNum, message: insErr.message });
    } else {
      if (aliasesParsed.aliases.length) {
        const aliasWrite = await upsertCatalogItemAliases(sb, ins.id, aliasesParsed.aliases);
        if (aliasWrite.error) {
          errors.push({ row: rowNum, message: aliasWrite.error.message });
          if (onProgress) onProgress(i + 1, total);
          continue;
        }
      }
      inserted.push(ref);
    }
    if (onProgress) onProgress(i + 1, total);
  }

  return {
    inserted: inserted.length,
    updated: updated.length,
    skipped: skipped.length,
    insertedRefs: inserted,
    updatedRefs: updated,
    skippedRefs: skipped,
    errors,
  };
}

/**
 * POST /import — multipart: file, duplicateMode=skip|update|fail, sheetIndex (excel)
 * Respuesta: NDJSON (application/x-ndjson): líneas { type: 'progress', current, total } y cierre { type: 'complete', ... }.
 */
router.post('/import', adminGuard, adminCatalogServiceDb, upload.single('file'), async (req, res) => {
  try {
    const file = req.file;
    if (!file) return res.status(400).json({ error: 'Archivo requerido (field: file)' });

    const duplicateMode = String(req.query.duplicateMode || req.body.duplicateMode || 'skip').toLowerCase();
    if (!['skip', 'update', 'fail'].includes(duplicateMode)) {
      return res.status(400).json({ error: 'duplicateMode debe ser skip, update o fail' });
    }

    const sheetIndex = Math.max(0, parseInt(String(req.query.sheetIndex ?? req.body.sheetIndex ?? '0'), 10) || 0);
    const mime = file.mimetype || '';
    const name = file.originalname || '';

    let rows = [];

    if (mime.includes('csv') || name.toLowerCase().endsWith('.csv')) {
      const text = file.buffer.toString('utf8');
      rows = parse(text, {
        columns: true,
        skip_empty_lines: true,
        trim: true,
      });
    } else if (isExcelImportFile(mime, name)) {
      const wb = XLSX.read(file.buffer, { type: 'buffer' });
      const sn = wb.SheetNames[sheetIndex];
      if (!sn) return res.status(400).json({ error: 'Hoja no encontrada' });
      const sheet = wb.Sheets[sn];
      rows = XLSX.utils.sheet_to_json(sheet, { defval: '' });
    } else if (mime.includes('pdf') || name.toLowerCase().endsWith('.pdf')) {
      return res.status(400).json({
        error: 'Importación PDF no está soportada; exporta a CSV o Excel e importa de nuevo.',
      });
    } else {
      return res.status(400).json({
        error:
          'Formato no soportado. Usa CSV o Excel (.xlsx, .xlsm, .xlsb, .xls, .xltx, .xltm).',
      });
    }

    if (rows.length > 0) {
      const normalized = normalizeBlankColumnHeaders(rows);
      rows = normalized.rows;
    }

    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('X-Accel-Buffering', 'no');

    const result = await runCatalogImportRows(rows, duplicateMode, (current, total) => {
      res.write(`${JSON.stringify({ type: 'progress', current, total })}\n`);
    }, req.supabase);
    res.write(`${JSON.stringify({ type: 'complete', ...result })}\n`);
    res.end();
  } catch (e) {
    if (!res.headersSent) {
      res.status(500).json({ error: e.message });
    } else {
      try {
        res.write(`${JSON.stringify({ type: 'error', message: e.message })}\n`);
        res.end();
      } catch (_) {
        /* ignore */
      }
    }
  }
});

const brandUpload = upload.fields([{ name: 'logo', maxCount: 1 }]);

/**
 * GET /brands — admin: listado completo con timestamps, nº de ítems y completitud ponderada
 */
router.get('/brands', adminGuard, adminCatalogServiceDb, async (req, res) => {
  try {
    const { data: brands, error } = await req.supabase
      .from('slot_catalog_brands')
      .select('id,name,logo_url,reference_prefix,created_at,updated_at')
      .order('name', { ascending: true });
    if (error) return res.status(500).json({ error: error.message });

    const allItems = [];
    const pageSize = 1000;
    let from = 0;
    while (true) {
      const to = from + pageSize - 1;
      const { data: itemRows, error: itemsError } = await req.supabase
        .from('slot_catalog_items')
        .select(
          'manufacturer_id, model_name, vehicle_type, traction, motor_position, image_url, commercial_release_year',
        )
        .not('manufacturer_id', 'is', null)
        .range(from, to);
      if (itemsError) return res.status(500).json({ error: itemsError.message });

      allItems.push(...(itemRows ?? []));

      if (!itemRows || itemRows.length < pageSize) break;
      from += pageSize;
    }

    const completenessByBrand = aggregateCompletenessByManufacturerId(allItems);

    const brandsWithCounts = (brands ?? []).map((brand) => {
      const metrics = completenessByBrand.get(String(brand.id));
      return {
        ...brand,
        catalog_items_count: metrics?.catalog_items_count ?? 0,
        weighted_completeness_percent: metrics?.weighted_completeness_percent ?? 0,
        fully_complete_count: metrics?.fully_complete_count ?? 0,
        incomplete_count: metrics?.incomplete_count ?? 0,
      };
    });

    res.json({ brands: brandsWithCounts });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/**
 * POST /brands — crear marca (multipart: name, logo opcional)
 */
router.post('/brands', adminGuard, adminCatalogServiceDb, brandUpload, async (req, res) => {
  try {
    const name = normalizeManufacturer(req.body.name);
    if (!name) return res.status(400).json({ error: 'name es obligatorio' });
    const prefParsed = parseReferencePrefixFromBody(req.body.reference_prefix);
    if (prefParsed.invalid) return res.status(400).json({ error: prefParsed.message });
    let logo_url = null;
    const logoFile = req.files?.logo?.[0];
    if (logoFile?.buffer) {
      logo_url = await uploadBrandLogoBuffer(req.supabase, logoFile.buffer, logoFile.mimetype || 'image/jpeg');
    }
    const { data, error } = await req.supabase
      .from('slot_catalog_brands')
      .insert([{ name, logo_url, reference_prefix: prefParsed.prefix }])
      .select('id,name,logo_url,reference_prefix,created_at,updated_at')
      .single();
    if (error) {
      if (error.code === '23505') return res.status(409).json({ error: 'Ya existe una marca con ese nombre' });
      return res.status(500).json({ error: error.message });
    }
    res.status(201).json(data);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/**
 * PUT /brands/:id — actualizar nombre y/o logo (clear_logo=true quita logo y borra objeto)
 */
router.put('/brands/:id', adminGuard, adminCatalogServiceDb, brandUpload, async (req, res) => {
  try {
    const { id } = req.params;
    if (!isUuid(id)) return res.status(404).json({ error: 'Marca no encontrada' });
    const { data: existing, error: fetchErr } = await req.supabase.from('slot_catalog_brands').select('*').eq('id', id).maybeSingle();
    if (fetchErr) return res.status(500).json({ error: fetchErr.message });
    if (!existing) return res.status(404).json({ error: 'Marca no encontrada' });

    const name = req.body.name !== undefined ? normalizeManufacturer(req.body.name) : existing.name;
    if (!name) return res.status(400).json({ error: 'name no puede estar vacío' });

    let reference_prefix = existing.reference_prefix;
    if (req.body.reference_prefix !== undefined) {
      const prefParsed = parseReferencePrefixFromBody(req.body.reference_prefix);
      if (prefParsed.invalid) return res.status(400).json({ error: prefParsed.message });
      reference_prefix = prefParsed.prefix;
    }

    let logo_url = existing.logo_url;
    const clearLogo = parseBodyBool(req.body.clear_logo);
    if (clearLogo) {
      if (existing.logo_url) await removeCatalogObjectByPublicUrl(req.supabase, existing.logo_url);
      logo_url = null;
    }
    const logoFile = req.files?.logo?.[0];
    if (logoFile?.buffer) {
      if (existing.logo_url) await removeCatalogObjectByPublicUrl(req.supabase, existing.logo_url);
      logo_url = await uploadBrandLogoBuffer(req.supabase, logoFile.buffer, logoFile.mimetype || 'image/jpeg');
    }

    const { data, error } = await req.supabase
      .from('slot_catalog_brands')
      .update({ name, logo_url, reference_prefix, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select('id,name,logo_url,reference_prefix,created_at,updated_at')
      .single();
    if (error) {
      if (error.code === '23505') return res.status(409).json({ error: 'Ya existe una marca con ese nombre' });
      return res.status(500).json({ error: error.message });
    }
    res.json(data);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/**
 * DELETE /brands/:id — solo si no hay ítems ni solicitudes de alta que referencien la marca
 */
router.delete('/brands/:id', adminGuard, adminCatalogServiceDb, async (req, res) => {
  try {
    const { id } = req.params;
    if (!isUuid(id)) return res.status(404).json({ error: 'Marca no encontrada' });
    const { count: itemCount, error: c1 } = await req.supabase
      .from('slot_catalog_items')
      .select('*', { count: 'exact', head: true })
      .eq('manufacturer_id', id);
    if (c1) return res.status(500).json({ error: c1.message });
    if ((itemCount ?? 0) > 0) {
      return res.status(409).json({ error: 'No se puede eliminar: hay ítems del catálogo que usan esta marca' });
    }
    const { count: reqCount, error: c2 } = await req.supabase
      .from('slot_catalog_insert_requests')
      .select('*', { count: 'exact', head: true })
      .eq('proposed_manufacturer_id', id);
    if (c2) return res.status(500).json({ error: c2.message });
    if ((reqCount ?? 0) > 0) {
      return res.status(409).json({ error: 'No se puede eliminar: hay solicitudes de alta que referencian esta marca' });
    }
    const { data: brand } = await req.supabase.from('slot_catalog_brands').select('logo_url').eq('id', id).maybeSingle();
    if (!brand) return res.status(404).json({ error: 'Marca no encontrada' });
    const { error } = await req.supabase.from('slot_catalog_brands').delete().eq('id', id);
    if (error) return res.status(500).json({ error: error.message });
    if (brand.logo_url) await removeCatalogObjectByPublicUrl(req.supabase, brand.logo_url);
    res.status(204).end();
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

function sendBarcodeAdminResult(res, result) {
  if (result?.error) return res.status(result.error.status).json({ error: result.error.message });
  return res.json(result);
}

/**
 * GET /admin/barcode-misses?status=pending&sort=users|scans|recent
 */
router.get('/admin/barcode-misses', adminGuard, adminCatalogServiceDb, async (req, res) => {
  try {
    const items = await listBarcodeMisses(req.supabase, {
      status: req.query.status,
      sort: req.query.sort,
    });
    res.json({ items });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/admin/barcode-misses/:ean/link', adminGuard, adminCatalogServiceDb, async (req, res) => {
  try {
    const result = await linkBarcodeMiss(
      req.supabase,
      req.params.ean,
      req.body?.catalog_item_id,
      req.user?.id,
    );
    sendBarcodeAdminResult(res, result);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/admin/barcode-misses/:ean/created', adminGuard, adminCatalogServiceDb, async (req, res) => {
  try {
    const result = await markBarcodeMissCreated(
      req.supabase,
      req.params.ean,
      req.body?.catalog_item_id,
      req.user?.id,
    );
    sendBarcodeAdminResult(res, result);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/admin/barcode-misses/:ean/ignore', adminGuard, adminCatalogServiceDb, async (req, res) => {
  try {
    const result = await ignoreBarcodeMiss(
      req.supabase,
      req.params.ean,
      req.body?.note,
      req.user?.id,
    );
    sendBarcodeAdminResult(res, result);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

module.exports = router;
