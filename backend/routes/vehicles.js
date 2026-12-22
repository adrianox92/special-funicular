/**
 * Imágenes de vehículo (Supabase Storage): ver ../lib/processVehicleImageBuffer.js,
 * ../lib/vehicleImageStorage.js — VEHICLE_IMAGE_MAX_UPLOAD_BYTES (default 12MB),
 * VEHICLE_IMAGE_MAX_EDGE_PX (default 1400), VEHICLE_IMAGE_WEBP_QUALITY (default 70),
 * VEHICLE_IMAGE_OUTPUT_FORMAT (webp|jpeg), etc.
 */
const express = require('express');
const router = express.Router();
const { createUserScopedClient } = require('../lib/supabaseClients');
const multer = require('multer');
const authMiddleware = require('../middleware/auth');
const { removeObjectByPublicUrl, removeAllObjectsInVehicleFolder } = require('../lib/vehicleImageStorage');
const { saveVehicleImagesFromMultipart } = require('../lib/vehicleImageUpload');
const { buildVehicleSpecsPdfBuffer, safeFilenamePart } = require('../lib/vehicleSpecsPdfBuilder');
const { resolvePublicVehicleCardImage } = require('../lib/publicVehicleCardImage');
const { fetchCatalogImageUrlsByIds } = require('../lib/fetchCatalogImageUrls');
const { generateCollectionVehiclesPDF } = require('../src/utils/collectionPdfGenerator');
const { updatePositionsAfterNewTiming } = require('../lib/positionTracker');
const { calculateDistanceAndSpeed, updateVehicleOdometer, DEFAULT_SCALE_FACTOR } = require('../lib/distanceCalculator');
const { updateVehicleTotalPrice, getOrCreateBaseSpecs } = require('../lib/vehicleSpecs');
const { insertReturnedComponentToInventory } = require('../lib/inventoryReturnFromComponent');
const {
  consumeInventoryStock,
  restoreStockDeductions,
  getPartStock,
  createZeroStockInventoryItem,
  INVENTORY_CREATED_AT_ZERO_NOTICE,
} = require('../lib/inventoryStockOps');
const { resolvePartId } = require('../lib/partsRegistry');
const { parseSupplyVoltageVolts } = require('../lib/pilotProfileUtils');
const { fetchTimingIdsWithLaps } = require('../lib/timingLapsHelper');
const { logDbError } = require('../lib/logDbError');
const { fetchVehicleImagesForVehicleIds } = require('../lib/fetchVehicleImagesForVehicleIds');
const { applyVehicleListFilters } = require('../lib/vehicleListFilters');
const { fetchDistinctVehicleManufacturers } = require('../lib/vehicleManufacturers');
const vehicleImport = require('../lib/vehicleImport');
const { resolveCatalogItemIdFromGarageRef } = require('../lib/resolveVehicleCatalogItem');
const { parseCatalogItemId, loadCatalogItemForVehicleLink } = require('../lib/parseCatalogItemId');
const { parsePostVehicleCreationSource } = require('../lib/vehicleCreationSource');
const { logVehicleSaveFailures } = require('../lib/logVehicleSaveError');
const {
  CATALOG_TECH_SPEC_SELECT,
  parseVehicleTechSpecsFromBody,
} = require('../lib/catalogTechSpecs');
const { resolveBaselineTimings, sortTimingsByBestLap } = require('../lib/syncTimingsQuery');
const { bestLapSecondsFromTimingRow } = require('../lib/personalBest');
const { formatSecondsToLapTime } = require('../lib/timingUtils');
const { resolveCircuitForTiming } = require('../lib/clubCircuits');


/** Columnas permitidas para GET /vehicles y /vehicles/export (ordenación). */
const VEHICLE_SORT_COLUMNS = {
  purchase_date: 'purchase_date',
  created_at: 'created_at',
  collection_number: 'collection_number',
  total_distance_meters: 'total_distance_meters',
  updated_at: 'updated_at',
  /** Modelo primero y fabricante como desempate (listado alfabético A-Z / Z-A). */
  model: 'model',
};

function parseVehicleCommercialYearFromBody(body) {
  const raw = body.commercial_release_year ?? body.commercial_release_date;
  if (raw == null || raw === '') return null;
  const n = parseInt(String(raw).trim(), 10);
  if (Number.isFinite(n) && n >= 1900 && n <= 2100) return n;
  const s = String(raw).trim().slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const y = parseInt(s.slice(0, 4), 10);
    return y >= 1900 && y <= 2100 ? y : null;
  }
  return null;
}

/** inline | angular | transverse — misma semántica que slot_catalog_items.motor_position */
function parseOptionalMotorPosition(raw) {
  if (raw == null || raw === '') return null;
  const s = String(raw).trim().toLowerCase();
  if (s === 'inline' || s === 'angular' || s === 'transverse') return s;
  if (s === 'en_linea' || s === 'en línea' || s === 'en linea' || s === 'lineal') return 'inline';
  if (s === 'en_angular' || s === 'en angular') return 'angular';
  if (s === 'transversal' || s === 'transversa' || s === 'en_transversal' || s === 'en transversal') return 'transverse';
  return null;
}

/** Dorsal + edición limitada: body/datos import tiene prioridad; si faltan dorsal y flag LE, se toman del catálogo. */
function mergeVehicleCatalogDefaults(fields, catalogRow) {
  const normText = (x) => {
    if (x == null) return null;
    const s = String(x).trim();
    return s === '' || s === 'null' ? null : s;
  };

  let dorsal = null;
  if (Object.prototype.hasOwnProperty.call(fields, 'dorsal')) {
    dorsal = normText(fields.dorsal);
  } else if (catalogRow?.dorsal != null) {
    dorsal = normText(catalogRow.dorsal);
  }

  let limited_edition = false;
  if (Object.prototype.hasOwnProperty.call(fields, 'limited_edition')) {
    limited_edition = fields.limited_edition === true || fields.limited_edition === 'true';
  } else if (catalogRow?.limited_edition) {
    limited_edition = true;
  }

  let limited_edition_unit_number = null;
  if (limited_edition) {
    const u = fields.limited_edition_unit_number;
    if (u != null && String(u).trim() !== '') {
      const n = parseInt(String(u).trim(), 10);
      if (Number.isFinite(n) && n >= 1) limited_edition_unit_number = n;
    }
  }

  return { dorsal, limited_edition, limited_edition_unit_number };
}

function parseVehicleSort(req) {
  const raw = String(req.query.sort || 'purchase_date').toLowerCase();
  const sortKey = Object.prototype.hasOwnProperty.call(VEHICLE_SORT_COLUMNS, raw) ? raw : 'purchase_date';
  const dirRaw = String(req.query.dir || 'desc').toLowerCase();
  const ascending = dirRaw === 'asc';
  return { column: VEHICLE_SORT_COLUMNS[sortKey], ascending };
}

/**
 * Alta de vehículo desde importación (misma semántica que POST / sin imágenes).
 * @param {import('@supabase/supabase-js').SupabaseClient} supabaseClient
 * @param {string} userId
 * @param {Record<string, unknown>} v — valores ya normalizados por vehicleImport.mapRowToVehicleValues
 */
async function insertVehicleFromImportValues(supabaseClient, userId, v) {
  const priceNum = v.price == null || v.price === '' ? null : Number(v.price);
  const total_price = v.modified ? null : priceNum != null ? priceNum : null;
  const scaleFactor =
    v.scale_factor === '' || v.scale_factor == null ? DEFAULT_SCALE_FACTOR : parseInt(String(v.scale_factor), 10);

  const commercial_release_year_val =
    v.commercial_release_year != null && v.commercial_release_year !== ''
      ? parseInt(String(v.commercial_release_year).trim(), 10)
      : null;
  const yearOk =
    commercial_release_year_val != null &&
    Number.isFinite(commercial_release_year_val) &&
    commercial_release_year_val >= 1900 &&
    commercial_release_year_val <= 2100;

  const catalog_item_id_val =
    v.catalog_item_id === '' || v.catalog_item_id == null ? null : String(v.catalog_item_id).trim();

  let catalogRow = null;
  if (catalog_item_id_val) {
    const { data: cr } = await supabaseClient
      .from('slot_catalog_items_with_ratings')
      .select('*')
      .eq('id', catalog_item_id_val)
      .maybeSingle();
    catalogRow = cr;
  }

  const traction_val =
    v.traction != null && String(v.traction).trim() !== ''
      ? String(v.traction).trim()
      : catalogRow?.traction != null && String(catalogRow.traction).trim() !== ''
        ? String(catalogRow.traction).trim()
        : null;
  const motor_position_val =
    v.motor_position != null && String(v.motor_position).trim() !== ''
      ? parseOptionalMotorPosition(v.motor_position)
      : parseOptionalMotorPosition(catalogRow?.motor_position);

  const { dorsal, limited_edition, limited_edition_unit_number } = mergeVehicleCatalogDefaults(v, catalogRow);

  const techSpecsParsed = parseVehicleTechSpecsFromBody(v, null, catalogRow, {
    fillFromCatalog: Boolean(catalogRow),
  });
  if (!techSpecsParsed.ok) {
    const err = new Error(techSpecsParsed.error);
    err.statusCode = 400;
    throw err;
  }

  const { data, error } = await supabaseClient
    .from('vehicles')
    .insert([
      {
        model: v.model,
        manufacturer: v.manufacturer,
        type: v.type,
        traction: traction_val,
        motor_position: motor_position_val,
        price: priceNum,
        total_price,
        purchase_date: v.purchase_date || null,
        purchase_place: v.purchase_place || null,
        modified: Boolean(v.modified),
        digital: Boolean(v.digital),
        museo: Boolean(v.museo),
        taller: Boolean(v.taller),
        anotaciones: v.anotaciones ?? null,
        reference: v.reference ?? null,
        dorsal,
        limited_edition,
        limited_edition_unit_number,
        scale_factor: !isNaN(scaleFactor) ? scaleFactor : DEFAULT_SCALE_FACTOR,
        commercial_release_year: yearOk ? commercial_release_year_val : null,
        catalog_item_id: catalog_item_id_val,
        creation_source: 'import',
        ...techSpecsParsed.specs,
        user_id: userId,
      },
    ])
    .select()
    .single();

  if (error) throw error;
  return data;
}

/**
 * @param {import('@supabase/supabase-js').SupabaseClient} supabaseClient
 * @param {string} userId
 * @param {string} vehicleId
 * @param {Record<string, unknown>} v
 */
async function updateVehicleFromImportValues(supabaseClient, userId, vehicleId, v) {
  const priceNum = v.price == null || v.price === '' ? null : Number(v.price);
  const total_price = v.modified ? null : priceNum != null ? priceNum : null;
  const scaleFactor =
    v.scale_factor === '' || v.scale_factor == null ? DEFAULT_SCALE_FACTOR : parseInt(String(v.scale_factor), 10);

  const commercial_release_year_val =
    v.commercial_release_year != null && v.commercial_release_year !== ''
      ? parseInt(String(v.commercial_release_year).trim(), 10)
      : null;
  const yearOk =
    commercial_release_year_val != null &&
    Number.isFinite(commercial_release_year_val) &&
    commercial_release_year_val >= 1900 &&
    commercial_release_year_val <= 2100;

  const catalog_item_id_val =
    v.catalog_item_id === '' || v.catalog_item_id == null ? null : String(v.catalog_item_id).trim();

  let catalogRow = null;
  if (catalog_item_id_val) {
    const { data: cr } = await supabaseClient
      .from('slot_catalog_items_with_ratings')
      .select('*')
      .eq('id', catalog_item_id_val)
      .maybeSingle();
    catalogRow = cr;
  }

  const traction_val =
    v.traction != null && String(v.traction).trim() !== ''
      ? String(v.traction).trim()
      : catalogRow?.traction != null && String(catalogRow.traction).trim() !== ''
        ? String(catalogRow.traction).trim()
        : null;
  const motor_position_val =
    v.motor_position != null && String(v.motor_position).trim() !== ''
      ? parseOptionalMotorPosition(v.motor_position)
      : parseOptionalMotorPosition(catalogRow?.motor_position);

  const { dorsal, limited_edition, limited_edition_unit_number } = mergeVehicleCatalogDefaults(v, catalogRow);

  const { data: existingForSpecs } = await supabaseClient
    .from('vehicles')
    .select(`id, catalog_item_id, ${CATALOG_TECH_SPEC_SELECT}`)
    .eq('id', vehicleId)
    .eq('user_id', userId)
    .maybeSingle();

  const isNewCatalogLink = Boolean(
    catalog_item_id_val && catalog_item_id_val !== existingForSpecs?.catalog_item_id,
  );
  const techSpecsParsed = parseVehicleTechSpecsFromBody(v, existingForSpecs, catalogRow, {
    fillFromCatalog: isNewCatalogLink,
  });
  if (!techSpecsParsed.ok) {
    const err = new Error(techSpecsParsed.error);
    err.statusCode = 400;
    throw err;
  }

  const updatePayload = {
    model: v.model,
    manufacturer: v.manufacturer,
    type: v.type,
    traction: traction_val,
    motor_position: motor_position_val,
    price: priceNum,
    total_price,
    purchase_date: v.purchase_date || null,
    purchase_place: v.purchase_place || null,
    modified: Boolean(v.modified),
    digital: Boolean(v.digital),
    museo: Boolean(v.museo),
    taller: Boolean(v.taller),
    anotaciones: v.anotaciones ?? null,
    reference: v.reference ?? null,
    dorsal,
    limited_edition,
    limited_edition_unit_number,
    scale_factor: !isNaN(scaleFactor) ? scaleFactor : DEFAULT_SCALE_FACTOR,
    commercial_release_year: yearOk ? commercial_release_year_val : null,
    ...techSpecsParsed.specs,
    updated_at: new Date().toISOString(),
  };
  if (catalog_item_id_val) {
    updatePayload.catalog_item_id = catalog_item_id_val;
  }

  const { data, error } = await supabaseClient
    .from('vehicles')
    .update(updatePayload)
    .eq('id', vehicleId)
    .eq('user_id', userId)
    .select()
    .single();

  if (error) throw error;
  return data;
}

/**
 * @param {import('@supabase/supabase-js').SupabaseClient} supabaseClient
 * @param {string} userId
 * @param {Record<string, unknown>} v
 * @returns {Promise<string|null>}
 */
async function findDuplicateVehicleId(supabaseClient, userId, v) {
  const ref = v.reference != null && String(v.reference).trim() !== '' ? String(v.reference).trim() : null;
  if (ref) {
    const { data, error } = await supabaseClient
      .from('vehicles')
      .select('id')
      .eq('user_id', userId)
      .eq('reference', ref)
      .eq('manufacturer', v.manufacturer)
      .limit(1);
    if (error) return null;
    return data?.[0]?.id ?? null;
  }
  const { data, error } = await supabaseClient
    .from('vehicles')
    .select('id')
    .eq('user_id', userId)
    .eq('manufacturer', v.manufacturer)
    .eq('model', v.model)
    .limit(1);
  if (error) return null;
  return data?.[0]?.id ?? null;
}

/** Solo campos editables del formulario; evita enviar id, user_id, odómetro, etc. desde multipart mal parseado. */
const VEHICLE_PUT_BODY_KEYS = [
  'model',
  'manufacturer',
  'type',
  'traction',
  'motor_position',
  'price',
  'purchase_date',
  'purchase_place',
  'anotaciones',
  'reference',
  'dorsal',
  'total_price',
  'commercial_release_year',
  'catalog_item_id',
  'limited_edition_unit_number',
];

/** Evita cadenas "null"/"undefined" o vacíos mal interpretados por Postgres (date, numeric, etc.) */
function normalizeFormScalar(value) {
  if (value == null) return null;
  if (typeof value === 'string') {
    const t = value.trim();
    if (t === '' || t === 'null' || t === 'undefined') return null;
    return value;
  }
  return value;
}

function vehicleScalarFieldsFromBody(body) {
  const o = {};
  for (const k of VEHICLE_PUT_BODY_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(body, k)) continue;
    let v = body[k];
    v = normalizeFormScalar(v);
    if (k === 'purchase_date') {
      o[k] = v;
    } else if (k === 'commercial_release_year') {
      if (v == null || v === '') o[k] = null;
      else {
        const n = parseInt(String(v).trim(), 10);
        o[k] = Number.isFinite(n) && n >= 1900 && n <= 2100 ? n : null;
      }
    } else if (k === 'price' || k === 'total_price') {
      if (v == null) o[k] = null;
      else {
        const n = Number(v);
        o[k] = Number.isNaN(n) ? null : n;
      }
    } else if (k === 'motor_position') {
      o[k] = parseOptionalMotorPosition(v);
    } else if (k === 'dorsal') {
      o[k] = v == null || String(v).trim() === '' ? null : String(v).trim();
    } else if (k === 'limited_edition_unit_number') {
      if (v == null || v === '') o[k] = null;
      else {
        const n = parseInt(String(v).trim(), 10);
        o[k] = Number.isFinite(n) && n >= 1 ? n : null;
      }
    } else {
      o[k] = v;
    }
  }
  return o;
}

/** Nulos al final en ASC y al principio en DESC para odómetro y última modificación. */
function orderOptsForVehicleSort(column, ascending) {
  if (column === 'total_distance_meters' || column === 'updated_at') {
    return { ascending, nullsFirst: !ascending };
  }
  return { ascending, nullsFirst: false };
}

/** Aplica ordenación a consultas de listado/export (desempate por fabricante si ordena por modelo). */
function applyVehicleListSort(query, sortColumn, ascending) {
  const orderOpts = orderOptsForVehicleSort(sortColumn, ascending);
  let q = query.order(sortColumn, orderOpts);
  if (sortColumn === 'model') {
    q = q.order('manufacturer', orderOpts);
  }
  return q;
}

async function fetchUserVehiclesForExport(supabase, userId, req) {
  const { column: sortColumn, ascending } = parseVehicleSort(req);
  let query = applyVehicleListSort(supabase.from('vehicles').select('*').eq('user_id', userId), sortColumn, ascending);
  query = applyVehicleListFilters(query, req.query);
  const { data: vehicles, error: vehiclesError } = await query;
  if (vehiclesError) throw vehiclesError;
  return vehicles || [];
}

const VEHICLE_IMAGE_MAX_UPLOAD_BYTES =
  Number(process.env.VEHICLE_IMAGE_MAX_UPLOAD_BYTES) > 0
    ? Number(process.env.VEHICLE_IMAGE_MAX_UPLOAD_BYTES)
    : 5 * 1024 * 1024;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: VEHICLE_IMAGE_MAX_UPLOAD_BYTES },
  fileFilter: (req, file, cb) => {
    if (file.mimetype && file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      const err = new Error('Solo se permiten archivos de imagen.');
      err.code = 'INVALID_IMAGE_TYPE';
      cb(err);
    }
  },
});

const VEHICLE_IMPORT_MAX_BYTES = 8 * 1024 * 1024;
const uploadVehicleImport = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: VEHICLE_IMPORT_MAX_BYTES },
});

function runVehicleImportUpload(req, res, next) {
  uploadVehicleImport.single('file')(req, res, (err) => {
    if (!err) return next();
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: 'El archivo supera 8 MB.' });
    }
    return res.status(400).json({ error: err.message || 'Error al subir el archivo' });
  });
}

/** multipart field `images`; respuestas 413/400 para límites y tipo */
function runVehicleImageUpload(req, res, next) {
  upload.array('images')(req, res, (err) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({
          error: 'La imagen supera el tamaño máximo permitido.',
        });
      }
    }
    if (err.code === 'INVALID_IMAGE_TYPE') {
      return res.status(400).json({ error: err.message });
    }
    return next(err);
  });
}

// Aplicar middleware de autenticación a todas las rutas
router.use(authMiddleware);
router.use((req, res, next) => {
  req.supabase = createUserScopedClient(req.headers.authorization);
  next();
});

const { evaluateGoalProgress } = require('../lib/trainingGoals');

/** PATCH /api/vehicles/training-goals/:goalId — desactivar o editar meta */
router.patch('/training-goals/:goalId', async (req, res) => {
  try {
    const { goalId } = req.params;
    const { active, target_value } = req.body;

    const { data: existing, error: fetchErr } = await req.supabase
      .from('training_goals')
      .select('*')
      .eq('id', goalId)
      .eq('user_id', req.user.id)
      .single();

    if (fetchErr || !existing) {
      return res.status(404).json({ error: 'Meta no encontrada' });
    }

    const patch = { updated_at: new Date().toISOString() };
    if (active !== undefined) patch.active = Boolean(active);
    if (target_value !== undefined) {
      const n = Number(target_value);
      if (!Number.isFinite(n) || n <= 0) {
        return res.status(400).json({ error: 'target_value debe ser un número positivo' });
      }
      patch.target_value = n;
    }

    const { data, error } = await req.supabase
      .from('training_goals')
      .update(patch)
      .eq('id', goalId)
      .eq('user_id', req.user.id)
      .select()
      .single();

    if (error) return res.status(500).json({ error: error.message });
    res.json(data);
  } catch (err) {
    console.error('PATCH /vehicles/training-goals/:goalId:', err);
    res.status(500).json({ error: err.message });
  }
});

const COMPONENT_PAYLOAD_KEYS = [
  'component_type', 'element', 'manufacturer', 'material', 'size', 'teeth',
  'color', 'rpm', 'gaus', 'price', 'url', 'sku', 'description', 'mounted_qty'
];

function pickComponentFields(obj) {
  if (!obj || typeof obj !== 'object') return {};
  const out = {};
  for (const k of COMPONENT_PAYLOAD_KEYS) {
    if (obj[k] !== undefined) out[k] = obj[k];
  }
  return out;
}

function modificationSnapshotFromRow(row) {
  const o = {};
  for (const k of COMPONENT_PAYLOAD_KEYS) {
    o[k] = row[k] ?? null;
  }
  return o;
}

function normalizeComponentValue(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number' && !Number.isNaN(v)) return v;
  if (typeof v === 'boolean') return v;
  const n = Number(v);
  if (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(n) && String(n) === String(Number(v))) return n;
  return String(v);
}

function modificationSnapshotsDiffer(prev, next) {
  for (const k of COMPONENT_PAYLOAD_KEYS) {
    if (normalizeComponentValue(prev[k]) !== normalizeComponentValue(next[k])) return true;
  }
  return false;
}

function listChangedSnapshotKeys(prev, next) {
  return COMPONENT_PAYLOAD_KEYS.filter(
    (k) => normalizeComponentValue(prev[k]) !== normalizeComponentValue(next[k])
  );
}

function parseChangeEffectiveDate(raw) {
  if (raw == null || raw === '') {
    return new Date().toISOString().slice(0, 10);
  }
  const s = String(raw).trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return new Date().toISOString().slice(0, 10);
  }
  return s;
}

/**
 * @swagger
 * /api/vehicles/export:
 *   get:
 *     summary: Exporta todos los vehículos del usuario
 *     tags:
 *       - Vehículos
 *     responses:
 *       200:
 *         description: Exportación de vehículos
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *
 * /api/vehicles/{id}:
 *   get:
 *     summary: Obtiene un vehículo por ID
 *     tags:
 *       - Vehículos
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: ID del vehículo
 *     responses:
 *       200:
 *         description: Detalles del vehículo
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *   put:
 *     summary: Actualiza un vehículo por ID y sus imágenes
 *     tags:
 *       - Vehículos
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: ID del vehículo
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *     responses:
 *       200:
 *         description: Vehículo actualizado
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *
 * /api/vehicles/{id}/images:
 *   get:
 *     summary: Obtiene las imágenes de un vehículo
 *     tags:
 *       - Vehículos
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: ID del vehículo
 *     responses:
 *       200:
 *         description: Imágenes del vehículo
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 type: object
 *
 * /api/vehicles:
 *   post:
 *     summary: Crea un nuevo vehículo
 *     tags:
 *       - Vehículos
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *     responses:
 *       201:
 *         description: Vehículo creado
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *
 * /api/vehicles/{id}/images/{viewType}:
 *   delete:
 *     summary: Elimina una imagen específica de un vehículo
 *     tags:
 *       - Vehículos
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: ID del vehículo
 *       - in: path
 *         name: viewType
 *         required: true
 *         schema:
 *           type: string
 *         description: Tipo de vista de la imagen
 *     responses:
 *       200:
 *         description: Imagen eliminada
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 */
// Endpoint para exportar vehículos (opcionalmente filtrados)
router.get('/export', async (req, res) => {
  try {
    const vehicles = await fetchUserVehiclesForExport(req.supabase, req.user.id, req);
    res.json({ vehicles });
  } catch (error) {
    console.error('Error en /vehicles/export:', error);
    res.status(500).json({ error: error.message });
  }
});

// PDF del listado de la colección (mismos filtros y orden que /export)
router.get('/export-pdf', async (req, res) => {
  try {
    const vehicles = await fetchUserVehiclesForExport(req.supabase, req.user.id, req);
    const ids = vehicles.map((v) => v.id).filter(Boolean);

    const urlByVehicleId = new Map();
    if (ids.length > 0) {
      const { data: images, error: imagesError, meta: imagesMeta } =
        await fetchVehicleImagesForVehicleIds(req.supabase, ids);

      if (imagesError) {
        logDbError('GET /api/vehicles/export-pdf images', imagesError, {
          userId: req.user.id,
          ...imagesMeta,
        });
        throw imagesError;
      }

      const grouped = new Map();
      for (const img of images || []) {
        if (!grouped.has(img.vehicle_id)) grouped.set(img.vehicle_id, []);
        grouped.get(img.vehicle_id).push(img);
      }

      const { map: catalogImageById, error: catalogImageError } = await fetchCatalogImageUrlsByIds(
        req.supabase,
        vehicles.map((v) => v.catalog_item_id),
      );
      if (catalogImageError) {
        logDbError('GET /api/vehicles/export-pdf catalog images', catalogImageError, {
          userId: req.user.id,
        });
        throw catalogImageError;
      }

      for (const v of vehicles) {
        const url = resolvePublicVehicleCardImage({
          vehicleImages: grouped.get(v.id) || [],
          catalogImageUrl: catalogImageById.get(v.catalog_item_id) || null,
        });
        if (url) urlByVehicleId.set(v.id, url);
      }
    }

    const rows = vehicles.map((v) => ({
      imageUrl: urlByVehicleId.get(v.id) || null,
      collection_number: v.collection_number,
      manufacturer: v.manufacturer,
      model: v.model,
      purchase_date: v.purchase_date,
      price: v.price,
      total_price: v.total_price,
    }));

    const pdfBuffer = await generateCollectionVehiclesPDF(rows);
    const datePart = new Date().toISOString().split('T')[0];
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="coleccion_vehiculos_${datePart}.pdf"`);
    res.send(pdfBuffer);
  } catch (error) {
    console.error('Error en /vehicles/export-pdf:', error);
    res.status(500).json({ error: error.message });
  }
});

// Fabricantes distintos en la colección del usuario (autocompletado de filtro)
router.get('/manufacturers', async (req, res) => {
  try {
    const manufacturers = await fetchDistinctVehicleManufacturers(req.supabase, req.user.id);
    res.json({ manufacturers });
  } catch (err) {
    console.error('Error en /vehicles/manufacturers:', err);
    res.status(500).json({ error: err.message });
  }
});

// Denominadores de escala 1:X distintos en la colección del usuario (select de filtro)
router.get('/scale-factors', async (req, res) => {
  try {
    const { data, error } = await req.supabase
      .from('vehicles')
      .select('scale_factor')
      .eq('user_id', req.user.id);

    if (error) throw error;

    const set = new Set();
    for (const row of data || []) {
      if (row?.scale_factor == null || row.scale_factor === '') continue;
      const n = parseInt(String(row.scale_factor), 10);
      if (Number.isFinite(n) && n > 0) set.add(n);
    }
    const scaleFactors = Array.from(set).sort((a, b) => a - b);
    res.json({ scaleFactors });
  } catch (err) {
    console.error('Error en /vehicles/scale-factors:', err);
    res.status(500).json({ error: err.message });
  }
});

const MAX_VEHICLE_IMPORT_ROWS = 5000;
const PREVIEW_ROWS_LIMIT = 150;

function normalizeVehicleImportMappingPayload(raw) {
  const out = {};
  for (const f of vehicleImport.VEHICLE_IMPORT_TARGET_FIELDS) {
    out[f.key] = null;
  }
  if (!raw || typeof raw !== 'object') return out;
  for (const k of Object.keys(raw)) {
    if (!Object.prototype.hasOwnProperty.call(out, k)) continue;
    const v = raw[k];
    if (v === '' || v == null || v === vehicleImport.IGNORE_FIELD) out[k] = null;
    else out[k] = String(v);
  }
  return out;
}

/**
 * POST /api/vehicles/import-preview — multipart: file, sheetIndex (opcional)
 * Devuelve cabeceras, mapeo sugerido y vista previa de filas.
 */
router.post('/import-preview', runVehicleImportUpload, async (req, res) => {
  try {
    const file = req.file;
    if (!file || !file.buffer) {
      return res.status(400).json({ error: 'Archivo requerido (campo: file)' });
    }
    const sheetIndex = Math.max(0, parseInt(String(req.body.sheetIndex ?? req.query.sheetIndex ?? '0'), 10) || 0);
    const { rows, headers, sheetName, firstDataRow1Based } = vehicleImport.parseImportFileBuffer(
      file.buffer,
      {
        mimetype: file.mimetype,
        originalname: file.originalname,
        sheetIndex,
      },
    );
    if (rows.length > MAX_VEHICLE_IMPORT_ROWS) {
      return res.status(400).json({
        error: `El archivo supera el máximo de ${MAX_VEHICLE_IMPORT_ROWS} filas de datos.`,
      });
    }
    const suggestedMapping = vehicleImport.inferColumnMapping(headers, rows);
    const sampleDataRows = vehicleImport.collectSampleDataRowsForPreview(rows, PREVIEW_ROWS_LIMIT, {
      firstDataRow1Based,
    });
    const previewFull = vehicleImport.buildPreviewResults(rows, suggestedMapping, { firstDataRow1Based });
    const preview = previewFull
      .filter((p) => !p.skip)
      .slice(0, PREVIEW_ROWS_LIMIT)
      .map((p) => ({
        index: p.index,
        sheetRow: p.sheetRow,
        ok: p.ok,
        errors: p.errors,
        warnings: p.warnings,
        values: p.values,
      }));

    res.json({
      headers,
      sheetName: sheetName ?? null,
      suggestedMapping,
      targetFields: vehicleImport.VEHICLE_IMPORT_TARGET_FIELDS,
      suggestAfterImport: vehicleImport.suggestAfterImportForMapping(suggestedMapping),
      rowCount: rows.length,
      firstDataRow1Based,
      preview,
      sampleDataRows,
    });
  } catch (err) {
    if (err.code === 'SHEET_NOT_FOUND') {
      return res.status(400).json({ error: err.message });
    }
    if (err.code === 'UNSUPPORTED_FORMAT') {
      return res.status(400).json({ error: err.message });
    }
    console.error('POST /vehicles/import-preview:', err);
    res.status(500).json({ error: err.message || 'Error al analizar el archivo' });
  }
});

/**
 * POST /api/vehicles/preview-mapped — JSON: { mapping, sampleDataRows }
 * Recalcula la vista previa según el mapeo (misma lógica que al importar).
 */
router.post('/preview-mapped', async (req, res) => {
  try {
    const { mapping: raw, sampleDataRows } = req.body || {};
    if (!Array.isArray(sampleDataRows) || sampleDataRows.length === 0) {
      return res.status(400).json({ error: 'sampleDataRows (array no vacío) es requerido' });
    }
    if (sampleDataRows.length > 200) {
      return res.status(400).json({ error: 'Máximo 200 filas de muestra' });
    }
    for (const item of sampleDataRows) {
      if (!item || typeof item.data !== 'object' || item.data == null) {
        return res.status(400).json({ error: 'Cada fila de muestra debe incluir { data: { ... } }' });
      }
    }
    const norm = normalizeVehicleImportMappingPayload(raw);
    const preview = vehicleImport.mapSampleRowsToPreviewItems(sampleDataRows, norm);
    res.json({
      preview,
      suggestAfterImport: vehicleImport.suggestAfterImportForMapping(norm),
    });
  } catch (err) {
    console.error('POST /vehicles/preview-mapped:', err);
    res.status(500).json({ error: err.message || 'Error al generar la vista previa' });
  }
});

/**
 * POST /api/vehicles/import — multipart: file, mapping (JSON), duplicateMode (skip|import|update), sheetIndex
 */
router.post('/import', runVehicleImportUpload, async (req, res) => {
  try {
    const file = req.file;
    if (!file || !file.buffer) {
      return res.status(400).json({ error: 'Archivo requerido (campo: file)' });
    }
    let mappingObj;
    try {
      mappingObj = JSON.parse(req.body.mapping || '{}');
    } catch {
      return res.status(400).json({ error: 'mapping debe ser un JSON válido' });
    }
    const mapping = normalizeVehicleImportMappingPayload(mappingObj);

    const duplicateMode = String(req.body.duplicateMode || req.query.duplicateMode || 'skip').toLowerCase();
    if (!['skip', 'import', 'update'].includes(duplicateMode)) {
      return res.status(400).json({ error: 'duplicateMode debe ser skip, import o update' });
    }
    const sheetIndex = Math.max(0, parseInt(String(req.body.sheetIndex ?? req.query.sheetIndex ?? '0'), 10) || 0);

    const { rows, headers, sheetName, firstDataRow1Based } = vehicleImport.parseImportFileBuffer(
      file.buffer,
      {
        mimetype: file.mimetype,
        originalname: file.originalname,
        sheetIndex,
      },
    );
    if (rows.length > MAX_VEHICLE_IMPORT_ROWS) {
      return res.status(400).json({
        error: `El archivo supera el máximo de ${MAX_VEHICLE_IMPORT_ROWS} filas de datos.`,
      });
    }

    const results = {
      inserted: 0,
      updated: 0,
      skipped: 0,
      failed: 0,
      catalogLinked: 0,
      errors: [],
    };

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const emptyRow = Object.values(row).every(
        (v) => v == null || (typeof v === 'string' && v.trim() === '') || v === '',
      );
      if (emptyRow) continue;

      const { values, errors, warnings } = vehicleImport.mapRowToVehicleValues(row, mapping);
      const sheetRow = i + firstDataRow1Based;
      if (errors.length > 0) {
        results.failed += 1;
        results.errors.push({ sheetRow, message: errors.join('; '), warnings });
        continue;
      }

      const dupId = await findDuplicateVehicleId(req.supabase, req.user.id, values);
      if (dupId && duplicateMode === 'skip') {
        results.skipped += 1;
        continue;
      }

      const catalogItemId = await resolveCatalogItemIdFromGarageRef(
        req.supabase,
        values.manufacturer,
        values.reference,
      );
      const rowValues = { ...values, catalog_item_id: catalogItemId || null };
      const linked = Boolean(catalogItemId);

      try {
        if (dupId && duplicateMode === 'update') {
          await updateVehicleFromImportValues(req.supabase, req.user.id, dupId, rowValues);
          results.updated += 1;
        } else {
          await insertVehicleFromImportValues(req.supabase, req.user.id, rowValues);
          results.inserted += 1;
        }
        if (linked) results.catalogLinked += 1;
      } catch (e) {
        results.failed += 1;
        results.errors.push({ sheetRow, message: e.message || String(e) });
      }
    }

    res.json({
      ...results,
      sheetName: sheetName ?? null,
      totalRows: rows.length,
    });
  } catch (err) {
    if (err.code === 'SHEET_NOT_FOUND') {
      return res.status(400).json({ error: err.message });
    }
    if (err.code === 'UNSUPPORTED_FORMAT') {
      return res.status(400).json({ error: err.message });
    }
    console.error('POST /vehicles/import:', err);
    res.status(500).json({ error: err.message || 'Error al importar' });
  }
});

/**
 * @swagger
 * /api/vehicles:
 *   get:
 *     summary: Obtiene la lista de vehículos del usuario autenticado
 *     tags:
 *       - Vehículos
 *     parameters:
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *         description: Número de página para la paginación
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *         description: Cantidad de resultados por página
 *       - in: query
 *         name: manufacturer
 *         schema:
 *           type: string
 *         description: Filtro parcial por fabricante (ilike)
 *       - in: query
 *         name: model
 *         schema:
 *           type: string
 *         description: Filtro parcial por modelo (ilike)
 *       - in: query
 *         name: type
 *         schema:
 *           type: string
 *       - in: query
 *         name: modified
 *         schema:
 *           type: string
 *         description: Sí/No o true/false
 *       - in: query
 *         name: digital
 *         schema:
 *           type: string
 *         description: Digital/Analógico o true/false
 *       - in: query
 *         name: filterMuseo
 *         schema:
 *           type: string
 *       - in: query
 *         name: filterTaller
 *         schema:
 *           type: string
 *         description: Con filterMuseo=true, OR (museo o taller)
 *       - in: query
 *         name: scale
 *         schema:
 *           type: integer
 *         description: Denominador de escala (p. ej. 32). Alias scale_factor.
 *     responses:
 *       200:
 *         description: Lista de vehículos y paginación
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 vehicles:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       id:
 *                         type: string
 *                       model:
 *                         type: string
 *                       manufacturer:
 *                         type: string
 *                       image:
 *                         type: string
 *                 pagination:
 *                   type: object
 *                   properties:
 *                     total:
 *                       type: integer
 *                     page:
 *                       type: integer
 *                     limit:
 *                       type: integer
 *                     totalPages:
 *                       type: integer
 *             examples:
 *               ejemplo:
 *                 value:
 *                   vehicles:
 *                     - id: "1"
 *                       model: "Audi R8"
 *                       manufacturer: "Audi"
 *                       image: "https://.../audi.jpg"
 *                   pagination:
 *                     total: 1
 *                     page: 1
 *                     limit: 25
 *                     totalPages: 1
 */
// Obtener todos los vehículos (con paginación)
router.get('/', async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 25;
    const from = (page - 1) * limit;
    const to = from + limit - 1;
    const { column: sortColumn, ascending } = parseVehicleSort(req);

    // Total del conjunto filtrado (mismos filtros que export CSV/PDF)
    const { count, error: countError } = await applyVehicleListFilters(
      req.supabase
        .from('vehicles')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', req.user.id),
      req.query,
    );

    if (countError) {
      logDbError('GET /api/vehicles count', countError, { userId: req.user.id });
      countError._dbErrorLogged = true;
      throw countError;
    }

    const total = count ?? 0;

    // Página del conjunto filtrado
    const { data: vehicles, error: vehiclesError } = await applyVehicleListSort(
      applyVehicleListFilters(
        req.supabase.from('vehicles').select('*').eq('user_id', req.user.id),
        req.query,
      ),
      sortColumn,
      ascending,
    ).range(from, to);

    if (vehiclesError) {
      logDbError('GET /api/vehicles list', vehiclesError, {
        userId: req.user.id,
        sort: req.query.sort || 'purchase_date',
        dir: req.query.dir || 'desc',
        page,
        limit,
      });
      vehiclesError._dbErrorLogged = true;
      throw vehiclesError;
    }

    const rows = Array.isArray(vehicles) ? vehicles : [];
    const vehicleIds = rows.map((v) => v.id);

    let images = [];
    if (vehicleIds.length > 0) {
      const { data: imgRows, error: imageError, meta: imagesMeta } =
        await fetchVehicleImagesForVehicleIds(req.supabase, vehicleIds);

      if (imageError) {
        logDbError('GET /api/vehicles images', imageError, {
          userId: req.user.id,
          ...imagesMeta,
        });
        imageError._dbErrorLogged = true;
        throw imageError;
      }
      images = imgRows || [];
    }

    const imagesByVehicle = new Map();
    for (const img of images) {
      if (!imagesByVehicle.has(img.vehicle_id)) {
        imagesByVehicle.set(img.vehicle_id, []);
      }
      imagesByVehicle.get(img.vehicle_id).push(img);
    }

    const { map: catalogImageById, error: catalogImageError } = await fetchCatalogImageUrlsByIds(
      req.supabase,
      rows.map((v) => v.catalog_item_id),
    );
    if (catalogImageError) {
      logDbError('GET /api/vehicles catalog images', catalogImageError, {
        userId: req.user.id,
        page,
        limit,
      });
      catalogImageError._dbErrorLogged = true;
      throw catalogImageError;
    }

    const result = rows.map((v) => ({
      ...v,
      image: resolvePublicVehicleCardImage({
        vehicleImages: imagesByVehicle.get(v.id) || [],
        catalogImageUrl: catalogImageById.get(v.catalog_item_id) || null,
      }),
    }));

    res.json({
      vehicles: result,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit)
      }
    });
  } catch (error) {
    if (!error?._dbErrorLogged) {
      logDbError('GET /api/vehicles', error, { userId: req.user?.id });
    }
    res.status(500).json({ error: error.message });
  }
});

// Obtener un vehículo por ID
router.get('/:id', async (req, res) => {
  const { id } = req.params;
  const { data, error } = await req.supabase
    .from('vehicles')
    .select(
      '*, catalog_item:slot_catalog_items!catalog_item_id ( limited_edition_total, image_url )',
    )
    .eq('id', id)
    .eq('user_id', req.user.id)
    .single();

  if (error) return res.status(500).json({ error: error.message });
  if (!data) return res.status(404).json({ error: 'Vehículo no encontrado' });

  res.json(data);
});

// Obtener imágenes de un vehículo
router.get('/:id/images', async (req, res) => {
  const { id } = req.params;
  const { data, error } = await req.supabase
    .from('vehicle_images')
    .select('image_url, view_type')
    .eq('vehicle_id', id);
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

// Actualizar un vehículo por ID y sus imágenes
router.put('/:id', runVehicleImageUpload, logVehicleSaveFailures('PUT /api/vehicles/:id'), async (req, res) => {
  try {
    const { id } = req.params;
    
    // Verificar que el vehículo pertenece al usuario
    const { data: existingVehicle, error: checkError } = await req.supabase
      .from('vehicles')
      .select(`id, modified, reference, manufacturer, catalog_item_id, ${CATALOG_TECH_SPEC_SELECT}`)
      .eq('id', id)
      .eq('user_id', req.user.id)
      .single();

    if (checkError || !existingVehicle) {
      return res.status(404).json({ error: 'Vehículo no encontrado' });
    }

    const updateData = {
      ...vehicleScalarFieldsFromBody(req.body),
      modified: req.body.modified === 'true',
      digital: req.body.digital === 'true',
      museo: req.body.museo === 'true',
      taller: req.body.taller === 'true',
      limited_edition: req.body.limited_edition === 'true',
    };
    if (req.body.scale_factor != null) {
      const sf = parseInt(req.body.scale_factor, 10);
      updateData.scale_factor = !isNaN(sf) ? sf : DEFAULT_SCALE_FACTOR;
    }

    delete updateData.created_at;
    delete updateData.updated_at;
    delete updateData.last_timing_created_at;
    delete updateData.creation_source;
    updateData.updated_at = new Date().toISOString();

    if (updateData.limited_edition === false) {
      updateData.limited_edition_unit_number = null;
    }

    // Si no está modificado, el total_price será igual al price
    if (updateData.modified === false) {
      updateData.total_price = Number(updateData.price);
    }

    const mergedRef =
      Object.prototype.hasOwnProperty.call(updateData, 'reference') && updateData.reference !== undefined
        ? updateData.reference
        : existingVehicle.reference;
    const mergedMfg =
      Object.prototype.hasOwnProperty.call(updateData, 'manufacturer') && updateData.manufacturer !== undefined
        ? updateData.manufacturer
        : existingVehicle.manufacturer;

    let catalogRowForLink = null;
    if (Object.prototype.hasOwnProperty.call(req.body, 'catalog_item_id')) {
      const parsedCat = parseCatalogItemId(req.body.catalog_item_id);
      if (parsedCat.error) return res.status(400).json({ error: parsedCat.error });
      if (parsedCat.value) {
        const loaded = await loadCatalogItemForVehicleLink(req.supabase, parsedCat.value);
        if (loaded.error) return res.status(500).json({ error: loaded.error.message });
        if (loaded.missing) return res.status(400).json({ error: 'catalog_item_id no existe en el catálogo' });
        updateData.catalog_item_id = loaded.row.id;
        catalogRowForLink = loaded.row;
      } else {
        updateData.catalog_item_id = await resolveCatalogItemIdFromGarageRef(req.supabase, mergedMfg, mergedRef);
      }
    } else {
      const resolved = await resolveCatalogItemIdFromGarageRef(req.supabase, mergedMfg, mergedRef);
      if (resolved) updateData.catalog_item_id = resolved;
    }

    const nextCatalogId =
      Object.prototype.hasOwnProperty.call(updateData, 'catalog_item_id')
        ? updateData.catalog_item_id
        : existingVehicle.catalog_item_id;
    const isNewCatalogLink = Boolean(nextCatalogId && nextCatalogId !== existingVehicle.catalog_item_id);

    let catalogRowForSpecs = null;
    if (isNewCatalogLink) {
      if (catalogRowForLink && catalogRowForLink.id === nextCatalogId) {
        catalogRowForSpecs = catalogRowForLink;
      } else {
        const loaded = await loadCatalogItemForVehicleLink(req.supabase, nextCatalogId);
        if (loaded.error) return res.status(500).json({ error: loaded.error.message });
        catalogRowForSpecs = loaded.row || null;
      }
    }

    const techSpecsParsed = parseVehicleTechSpecsFromBody(
      req.body,
      existingVehicle,
      catalogRowForSpecs,
      { fillFromCatalog: isNewCatalogLink },
    );
    if (!techSpecsParsed.ok) {
      return res.status(400).json({ error: techSpecsParsed.error });
    }
    Object.assign(updateData, techSpecsParsed.specs);

    // Actualizar datos del vehículo
    const { data, error } = await req.supabase
      .from('vehicles')
      .update(updateData)
      .eq('id', id)
      .select()
      .single();
    if (error) return res.status(500).json({ error: error.message });

    if (req.files && req.files.length > 0) {
      try {
        await saveVehicleImagesFromMultipart(req.supabase, id, req.files, { replacePerView: true });
      } catch (e) {
        if (e.code === 'INVALID_IMAGE') {
          return res.status(400).json({ error: e.message || 'No se pudo procesar la imagen' });
        }
        console.error('saveVehicleImagesFromMultipart (PUT)', e);
        return res.status(500).json({ error: e.message || 'Error al subir imágenes' });
      }
    }

    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Crear un vehículo
router.post('/', runVehicleImageUpload, logVehicleSaveFailures('POST /api/vehicles'), async (req, res) => {
  try {
    const {
      model,
      manufacturer,
      type,
      traction,
      motor_position,
      price,
      purchase_date,
      purchase_place,
      modified,
      digital,
      museo,
      taller,
      anotaciones,
      reference,
      scale_factor,
      commercial_release_year,
      commercial_release_date,
      catalog_item_id,
    } = req.body;

    // Campos numéricos: convertir vacío a null para evitar "invalid input syntax for type numeric"
    const priceNum = (price === '' || price == null) ? null : Number(price);
    const total_price = modified === 'true' ? null : (priceNum != null ? priceNum : null);
    const scaleFactor = (scale_factor === '' || scale_factor == null) ? DEFAULT_SCALE_FACTOR : parseInt(scale_factor, 10);

    const commercial_release_year_val = parseVehicleCommercialYearFromBody({
      commercial_release_year,
      commercial_release_date,
    });
    const parsedCreationSource = parsePostVehicleCreationSource(req.body.creation_source);
    if (parsedCreationSource.error) {
      return res.status(400).json({ error: parsedCreationSource.error });
    }

    const parsedCatalog = parseCatalogItemId(catalog_item_id);
    if (parsedCatalog.error) {
      return res.status(400).json({ error: parsedCatalog.error });
    }

    let catalog_item_id_val = parsedCatalog.value;

    if (!catalog_item_id_val && reference && manufacturer) {
      catalog_item_id_val = await resolveCatalogItemIdFromGarageRef(
        req.supabase,
        manufacturer,
        reference,
      );
    }

    let catalogRow = null;
    if (catalog_item_id_val) {
      const loaded = await loadCatalogItemForVehicleLink(req.supabase, catalog_item_id_val);
      if (loaded.error) return res.status(500).json({ error: loaded.error.message });
      if (loaded.missing) {
        return res.status(400).json({ error: 'catalog_item_id no existe en el catálogo' });
      }
      catalogRow = loaded.row;
      catalog_item_id_val = loaded.row.id;
    }

    const traction_val =
      traction != null && String(traction).trim() !== ''
        ? String(traction).trim()
        : catalogRow?.traction != null && String(catalogRow.traction).trim() !== ''
          ? String(catalogRow.traction).trim()
          : null;
    const motor_position_val =
      motor_position != null && String(motor_position).trim() !== ''
        ? parseOptionalMotorPosition(motor_position)
        : parseOptionalMotorPosition(catalogRow?.motor_position);

    const { dorsal, limited_edition, limited_edition_unit_number } = mergeVehicleCatalogDefaults(
      {
        dorsal: req.body.dorsal,
        limited_edition: req.body.limited_edition,
        limited_edition_unit_number: req.body.limited_edition_unit_number,
      },
      catalogRow,
    );

    const techSpecsParsed = parseVehicleTechSpecsFromBody(req.body, null, catalogRow, {
      fillFromCatalog: Boolean(catalogRow),
    });
    if (!techSpecsParsed.ok) {
      return res.status(400).json({ error: techSpecsParsed.error });
    }

    // Añadir user_id al crear el vehículo
    const { data, error } = await req.supabase
      .from('vehicles')
      .insert([
        {
          model,
          manufacturer,
          type,
          traction: traction_val,
          motor_position: motor_position_val,
          price: priceNum,
          total_price,
          purchase_date: purchase_date || null,
          purchase_place: purchase_place || null,
          modified: modified === 'true',
          digital: digital === 'true',
          museo: museo === 'true',
          taller: taller === 'true',
          anotaciones,
          reference,
          dorsal,
          limited_edition,
          limited_edition_unit_number,
          scale_factor: !isNaN(scaleFactor) ? scaleFactor : DEFAULT_SCALE_FACTOR,
          commercial_release_year: commercial_release_year_val,
          catalog_item_id: catalog_item_id_val,
          creation_source: parsedCreationSource.value,
          ...techSpecsParsed.specs,
          user_id: req.user.id,
        },
      ])
      .select()
      .single();
    if (error) return res.status(500).json({ error: error.message });

    if (req.files && req.files.length > 0) {
      try {
        await saveVehicleImagesFromMultipart(req.supabase, data.id, req.files, { replacePerView: false });
      } catch (e) {
        if (e.code === 'INVALID_IMAGE') {
          return res.status(400).json({ error: e.message || 'No se pudo procesar la imagen' });
        }
        console.error('saveVehicleImagesFromMultipart (POST)', e);
        return res.status(500).json({ error: e.message || 'Error al subir imágenes' });
      }
    }

    res.status(201).json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Eliminar una imagen específica de un vehículo
router.delete('/:id/images/:viewType', async (req, res) => {
  try {
    const { id, viewType } = req.params;
    
    // Primero obtener la información de la imagen para poder eliminarla del storage
    const { data: imageData, error: fetchError } = await req.supabase
      .from('vehicle_images')
      .select('image_url')
      .eq('vehicle_id', id)
      .eq('view_type', viewType)
      .single();

    if (imageData && imageData.image_url) {
      const { error: storageError } = await removeObjectByPublicUrl(req.supabase, imageData.image_url);
      if (storageError) {
        console.error('Error al eliminar del storage:', storageError);
      }
    }

    // Intentar eliminar el registro de la base de datos
    const { error: deleteError } = await req.supabase
      .from('vehicle_images')
      .delete()
      .eq('vehicle_id', id)
      .eq('view_type', viewType);

    // Si hay error al eliminar de la BD, lo reportamos
    if (deleteError) {
      console.error('Error al eliminar de la base de datos:', deleteError);
      return res.status(500).json({ error: deleteError.message });
    }

    // Devolvemos éxito independientemente de si la imagen existía o no
    res.json({ message: 'Operación completada' });
  } catch (err) {
    console.error('Error al eliminar imagen:', err);
    res.status(500).json({ error: err.message });
  }
});

// Eliminar un vehículo por ID
router.delete('/:id', async (req, res) => {
  const { id } = req.params;

  const { data: existingVehicle, error: checkError } = await req.supabase
    .from('vehicles')
    .select('id')
    .eq('id', id)
    .eq('user_id', req.user.id)
    .single();

  if (checkError || !existingVehicle) {
    return res.status(404).json({ error: 'Vehículo no encontrado' });
  }

  try {
    await removeAllObjectsInVehicleFolder(req.supabase, id);
  } catch (storageErr) {
    console.error('removeAllObjectsInVehicleFolder', storageErr);
    return res.status(500).json({
      error: storageErr.message || 'Error al eliminar archivos del almacenamiento',
    });
  }

  const { error: imagesError } = await req.supabase.from('vehicle_images').delete().eq('vehicle_id', id);

  if (imagesError) {
    return res.status(500).json({ error: 'Error al eliminar las imágenes del vehículo' });
  }

  const { error } = await req.supabase.from('vehicles').delete().eq('id', id).eq('user_id', req.user.id);

  if (error) {
    return res.status(500).json({ error: error.message });
  }

  res.json({ message: 'Vehículo eliminado correctamente' });
});

// Obtener especificaciones técnicas de un vehículo (con componentes)
router.get('/:id/technical-specs', async (req, res) => {
  try {
    const { id } = req.params;
    // Verificar que el vehículo pertenece al usuario
    const { data: existingVehicle, error: checkError } = await req.supabase
      .from('vehicles')
      .select('id')
      .eq('id', id)
      .eq('user_id', req.user.id)
      .single();
    if (checkError || !existingVehicle) {
      return res.status(404).json({ error: 'Vehículo no encontrado' });
    }
    // Obtener especificaciones técnicas
    const { data: specs, error: specsError } = await req.supabase
      .from('technical_specs')
      .select('*')
      .eq('vehicle_id', id)
      .order('created_at', { ascending: false });
    if (specsError) {
      return res.status(500).json({ error: specsError.message });
    }
    // Obtener componentes para todas las especificaciones
    const specIds = specs.map(s => s.id);
    let components = [];
    if (specIds.length > 0) {
      const { data: comps, error: compsError } = await req.supabase
        .from('components')
        .select('*')
        .in('tech_spec_id', specIds);
      if (compsError) {
        return res.status(500).json({ error: compsError.message });
      }
      components = comps;
    }
    const modSpecIds = specs.filter(s => s.is_modification).map(s => s.id);
    const modComponentIds = components
      .filter(c => modSpecIds.includes(c.tech_spec_id))
      .map(c => c.id);
    let historyByComponentId = {};
    if (modComponentIds.length > 0) {
      const { data: histRows, error: histError } = await req.supabase
        .from('component_modification_history')
        .select('id, component_id, effective_date, previous_snapshot, created_at')
        .eq('vehicle_id', id)
        .eq('user_id', req.user.id)
        .in('component_id', modComponentIds)
        .order('effective_date', { ascending: false });
      if (!histError && histRows) {
        for (const row of histRows) {
          if (!historyByComponentId[row.component_id]) {
            historyByComponentId[row.component_id] = [];
          }
          historyByComponentId[row.component_id].push({
            id: row.id,
            effective_date: row.effective_date,
            previous_snapshot: row.previous_snapshot,
            created_at: row.created_at
          });
        }
      }
    }
    // Asociar componentes a cada especificación
    const specsWithComponents = specs.map(spec => ({
      ...spec,
      components: components
        .filter(c => c.tech_spec_id === spec.id)
        .map(c => ({
          ...c,
          change_history: spec.is_modification
            ? (historyByComponentId[c.id] || [])
            : undefined
        }))
    }));
    res.json(specsWithComponents);
  } catch (err) {
    console.error('Error al obtener especificaciones técnicas:', err);
    res.status(500).json({ error: err.message });
  }
});

// Crear un componente en una especificación técnica
router.post('/:id/technical-specs', async (req, res) => {
  try {
    const { id } = req.params;
    const { is_modification, components } = req.body;

    // Verificar que el vehículo pertenece al usuario
    const { data: existingVehicle, error: checkError } = await req.supabase
      .from('vehicles')
      .select('id')
      .eq('id', id)
      .eq('user_id', req.user.id)
      .single();
    if (checkError || !existingVehicle) {
      return res.status(404).json({ error: 'Vehículo no encontrado' });
    }

    // Obtener o crear las especificaciones base
    const specs = await getOrCreateBaseSpecs(req.supabase, id);
    const targetSpec = is_modification ? specs.modification : specs.technical;

    // Crear los componentes asociados (con identidad canónica y descuento de inventario)
    let createdComponents = [];
    const allDeductions = [];
    const createdZeroStockItemIds = [];
    let createdInventoryAtZero = false;
    const rollbackStockSideEffects = async () => {
      await restoreStockDeductions(req.supabase, req.user.id, allDeductions);
      for (const itemId of createdZeroStockItemIds) {
        await req.supabase.from('inventory_items').delete().eq('id', itemId).eq('user_id', req.user.id);
      }
    };
    if (Array.isArray(components) && components.length > 0) {
      const compsToInsert = [];
      for (const c of components) {
        const picked = pickComponentFields(c);
        const mountedQty = Math.max(1, parseInt(picked.mounted_qty, 10) || 1);
        picked.mounted_qty = mountedQty;

        const resolved = await resolvePartId(req.supabase, req.user.id, {
          component_type: picked.component_type,
          name: picked.element,
          element: picked.element,
          manufacturer: picked.manufacturer,
          reference: picked.sku,
          sku: picked.sku,
          teeth: picked.teeth,
          rpm: picked.rpm,
          material: picked.material,
          size: picked.size,
          color: picked.color,
          gaus: picked.gaus,
          url: picked.url,
          description: picked.description,
        });
        if (!resolved.ok) {
          await rollbackStockSideEffects();
          return res.status(500).json({ error: resolved.error });
        }

        const wantDeduct =
          c?.deduct_from_inventory === true ||
          req.body.deduct_from_inventory === true ||
          Boolean(c?.source_inventory_item_id);

        let sourceInventoryItemId = c?.source_inventory_item_id || null;
        if (wantDeduct) {
          let missingFromInventory = false;
          if (is_modification) {
            const stock = await getPartStock(req.supabase, req.user.id, resolved.part.id);
            if (!stock.ok) {
              await rollbackStockSideEffects();
              return res.status(500).json({ error: stock.error });
            }
            missingFromInventory = (stock.lines || []).length === 0;
          }

          if (missingFromInventory) {
            const createdInv = await createZeroStockInventoryItem(req.supabase, {
              userId: req.user.id,
              part: resolved.part,
              purchasePrice: picked.price,
            });
            if (!createdInv.ok) {
              await rollbackStockSideEffects();
              return res.status(500).json({ error: createdInv.error });
            }
            createdZeroStockItemIds.push(createdInv.item.id);
            sourceInventoryItemId = createdInv.item.id;
            createdInventoryAtZero = true;
          } else {
            const consumed = await consumeInventoryStock(req.supabase, {
              userId: req.user.id,
              partId: resolved.part.id,
              itemId: sourceInventoryItemId,
              qty: mountedQty,
            });
            if (!consumed.ok) {
              await rollbackStockSideEffects();
              return res.status(consumed.status || 400).json({
                error: consumed.error,
                ...(consumed.code ? { code: consumed.code } : {}),
              });
            }
            allDeductions.push(...consumed.deductions);
            sourceInventoryItemId = consumed.sourceInventoryItemId || sourceInventoryItemId;
          }
        }

        compsToInsert.push({
          ...picked,
          tech_spec_id: targetSpec.id,
          part_id: resolved.part.id,
          source_inventory_item_id: sourceInventoryItemId,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });
      }

      const { data: comps, error: compsError } = await req.supabase
        .from('components')
        .insert(compsToInsert)
        .select();
      if (compsError) {
        await rollbackStockSideEffects();
        return res.status(500).json({ error: compsError.message });
      }
      createdComponents = comps;
    }

    if (is_modification) {
      await updateVehicleTotalPrice(req.supabase, id);
    }

    res.status(201).json({
      ...targetSpec,
      components: createdComponents,
      ...(createdInventoryAtZero
        ? {
            inventory_created_at_zero: true,
            inventory_notice: INVENTORY_CREATED_AT_ZERO_NOTICE,
          }
        : {}),
    });
  } catch (err) {
    console.error('Error al crear componente:', err);
    res.status(500).json({ error: err.message });
  }
});

// Actualizar un componente específico en una especificación técnica
router.put('/:id/technical-specs/:specId/components/:componentId', async (req, res) => {
  try {
    const { id, specId, componentId } = req.params;
    const { is_modification, components, change_effective_date } = req.body;

    // Verificar que el vehículo pertenece al usuario
    const { data: existingVehicle, error: checkError } = await req.supabase
      .from('vehicles')
      .select('id, user_id, model, manufacturer')
      .eq('id', id)
      .eq('user_id', req.user.id)
      .single();
    if (checkError || !existingVehicle) {
      return res.status(404).json({ error: 'Vehículo no encontrado' });
    }

    const returnRemovedToInventory = req.body.return_removed_to_inventory === true;

    // Verificar que la especificación pertenece al vehículo y es del tipo correcto
    const { data: existingSpec, error: specCheckError } = await req.supabase
      .from('technical_specs')
      .select('id, is_modification')
      .eq('id', specId)
      .eq('vehicle_id', id)
      .single();
    if (specCheckError || !existingSpec) {
      return res.status(404).json({ error: 'Especificación técnica no encontrada' });
    }
    if (existingSpec.is_modification !== is_modification) {
      return res.status(400).json({ error: 'Tipo de especificación incorrecto' });
    }

    // Verificar que el componente existe y pertenece a la especificación
    const { data: existingComponent, error: compCheckError } = await req.supabase
      .from('components')
      .select('*')
      .eq('id', componentId)
      .eq('tech_spec_id', specId)
      .single();
    if (compCheckError || !existingComponent) {
      return res.status(404).json({ error: 'Componente no encontrado' });
    }

    const pickedUpdate = pickComponentFields(components && components[0]);
    const prevSnap = modificationSnapshotFromRow(existingComponent);
    const nextSnap = { ...prevSnap, ...pickedUpdate };
    const shouldRecordHistory =
      is_modification === true && modificationSnapshotsDiffer(prevSnap, nextSnap);

    const resolvedPart = await resolvePartId(req.supabase, req.user.id, {
      component_type: nextSnap.component_type,
      name: nextSnap.element,
      element: nextSnap.element,
      manufacturer: nextSnap.manufacturer,
      reference: nextSnap.sku,
      sku: nextSnap.sku,
      teeth: nextSnap.teeth,
      rpm: nextSnap.rpm,
      material: nextSnap.material,
      size: nextSnap.size,
      color: nextSnap.color,
      gaus: nextSnap.gaus,
      url: nextSnap.url,
      description: nextSnap.description,
    });
    if (!resolvedPart.ok) {
      return res.status(500).json({ error: resolvedPart.error });
    }
    const nextPartId = resolvedPart.part.id;

    const changedKeys = listChangedSnapshotKeys(prevSnap, nextSnap);
    const onlyMountedQtyChanged = changedKeys.length === 1 && changedKeys[0] === 'mounted_qty';
    const oldQ = Math.max(1, parseInt(existingComponent.mounted_qty, 10) || 1);
    const newQ = Math.max(1, parseInt(nextSnap.mounted_qty, 10) || 1);

    let deductMeta = null;
    const cameFromInventory = Boolean(existingComponent.source_inventory_item_id);
    const wantDeductIncrease =
      (cameFromInventory || req.body.deduct_from_inventory === true) &&
      onlyMountedQtyChanged &&
      newQ > oldQ;
    if (wantDeductIncrease) {
      const delta = newQ - oldQ;
      const consumed = await consumeInventoryStock(req.supabase, {
        userId: req.user.id,
        partId: existingComponent.part_id || nextPartId,
        itemId: existingComponent.source_inventory_item_id,
        qty: delta,
      });
      if (!consumed.ok) {
        return res.status(consumed.status || 400).json({
          error: consumed.error,
          ...(consumed.code ? { code: consumed.code } : {}),
        });
      }
      deductMeta = {
        deductions: consumed.deductions,
        qty: consumed.deductedQty,
      };
    }

    let insertedHistoryId = null;
    if (shouldRecordHistory) {
      const effectiveDate = parseChangeEffectiveDate(change_effective_date);
      const { data: insertedHist, error: histInsertError } = await req.supabase
        .from('component_modification_history')
        .insert({
          user_id: req.user.id,
          vehicle_id: id,
          component_id: componentId,
          tech_spec_id: specId,
          effective_date: effectiveDate,
          previous_snapshot: prevSnap
        })
        .select('id')
        .single();
      if (histInsertError) {
        if (deductMeta) {
          await restoreStockDeductions(req.supabase, req.user.id, deductMeta.deductions);
        }
        return res.status(500).json({ error: histInsertError.message });
      }
      insertedHistoryId = insertedHist?.id;
    }

    const { error: updateError } = await req.supabase
      .from('components')
      .update({
        ...pickedUpdate,
        part_id: nextPartId,
        updated_at: new Date().toISOString()
      })
      .eq('id', componentId);

    if (updateError) {
      if (insertedHistoryId) {
        await req.supabase.from('component_modification_history').delete().eq('id', insertedHistoryId);
      }
      if (deductMeta) {
        await restoreStockDeductions(req.supabase, req.user.id, deductMeta.deductions);
      }
      return res.status(500).json({ error: updateError.message });
    }

    // Si es una modificación, actualizar el precio total del vehículo
    if (is_modification) {
      await updateVehicleTotalPrice(req.supabase, id);
    }

    // Obtener el componente actualizado
    const { data: updatedComponent, error: getUpdatedError } = await req.supabase
      .from('components')
      .select('*')
      .eq('id', componentId)
      .single();

    if (getUpdatedError) {
      return res.status(500).json({ error: getUpdatedError.message });
    }

    let inventoryReturnError = null;
    const skipReturnBecauseQtyIncrease = onlyMountedQtyChanged && newQ > oldQ;
    if (shouldRecordHistory && returnRemovedToInventory && !skipReturnBecauseQtyIncrease) {
      const vehicleLabel =
        [existingVehicle.manufacturer, existingVehicle.model].filter(Boolean).join(' ').trim() || null;
      let returnSnap = prevSnap;
      if (onlyMountedQtyChanged && newQ < oldQ) {
        returnSnap = { ...prevSnap, mounted_qty: oldQ - newQ };
      }
      const invResult = await insertReturnedComponentToInventory(req.supabase, {
        userId: req.user.id,
        snapshot: returnSnap,
        vehicleLabel,
        partId: existingComponent.part_id || nextPartId,
      });
      if (!invResult.ok) {
        inventoryReturnError = invResult.error;
        console.error('insertReturnedComponentToInventory (PUT component):', invResult.error);
      }
    }

    res.json({
      ...existingSpec,
      components: [updatedComponent],
      ...(inventoryReturnError ? { inventory_return_error: inventoryReturnError } : {}),
      ...(deductMeta ? { inventory_deducted_qty: deductMeta.qty } : {}),
    });
  } catch (err) {
    console.error('Error al actualizar componente:', err);
    res.status(500).json({ error: err.message });
  }
});

// Eliminar un componente específico de una especificación técnica
router.delete('/:id/technical-specs/:specId/components/:componentId', async (req, res) => {
  try {
    const { id, specId, componentId } = req.params;

    const returnToInventory =
      req.body?.return_to_inventory === true ||
      req.query.return_to_inventory === 'true' ||
      req.query.return_to_inventory === '1';

    // Verificar que el vehículo pertenece al usuario
    const { data: existingVehicle, error: checkError } = await req.supabase
      .from('vehicles')
      .select('id, model, manufacturer')
      .eq('id', id)
      .eq('user_id', req.user.id)
      .single();
    if (checkError || !existingVehicle) {
      return res.status(404).json({ error: 'Vehículo no encontrado' });
    }

    // Verificar que la especificación pertenece al vehículo
    const { data: existingSpec, error: specCheckError } = await req.supabase
      .from('technical_specs')
      .select('id, is_modification')
      .eq('id', specId)
      .eq('vehicle_id', id)
      .single();
    if (specCheckError || !existingSpec) {
      return res.status(404).json({ error: 'Especificación técnica no encontrada' });
    }

    // Verificar que el componente existe y pertenece a la especificación
    const { data: existingComponent, error: compCheckError } = await req.supabase
      .from('components')
      .select('*')
      .eq('id', componentId)
      .eq('tech_spec_id', specId)
      .single();
    if (compCheckError || !existingComponent) {
      return res.status(404).json({ error: 'Componente no encontrado' });
    }

    if (returnToInventory) {
      const prevSnap = modificationSnapshotFromRow(existingComponent);
      const vehicleLabel =
        [existingVehicle.manufacturer, existingVehicle.model].filter(Boolean).join(' ').trim() || null;
      const invResult = await insertReturnedComponentToInventory(req.supabase, {
        userId: req.user.id,
        snapshot: prevSnap,
        vehicleLabel,
        partId: existingComponent.part_id || null,
      });
      if (!invResult.ok) {
        console.error('insertReturnedComponentToInventory (DELETE component):', invResult.error);
        return res.status(500).json({
          error: `No se pudo añadir al inventario la pieza retirada: ${invResult.error}`,
        });
      }
    }

    // Eliminar solo el componente específico
    const { error: deleteError } = await req.supabase
      .from('components')
      .delete()
      .eq('id', componentId)
      .eq('tech_spec_id', specId);

    if (deleteError) {
      return res.status(500).json({ error: deleteError.message });
    }

    // Si era una modificación, actualizar el precio total
    if (existingSpec.is_modification) {
      await updateVehicleTotalPrice(req.supabase, id);
    }

    res.json({ message: 'Componente eliminado correctamente' });
  } catch (err) {
    console.error('Error al eliminar componente:', err);
    res.status(500).json({ error: err.message });
  }
});

// Baseline de entrenamiento guiado (misma lógica que GET /api/sync/timings en Lap Timer)
router.get('/:id/training-baseline', async (req, res) => {
  try {
    const { id } = req.params;
    const { circuit_id, lane } = req.query;

    if (!circuit_id) {
      return res.status(400).json({ error: 'circuit_id es requerido' });
    }

    const { data: existingVehicle, error: checkError } = await req.supabase
      .from('vehicles')
      .select('id')
      .eq('id', id)
      .eq('user_id', req.user.id)
      .single();

    if (checkError || !existingVehicle) {
      return res.status(404).json({ error: 'Vehículo no encontrado' });
    }

    const resolved = await resolveCircuitForTiming(req.supabase, req.user.id, circuit_id);
    if (!resolved.ok) {
      return res.status(resolved.status).json({ error: resolved.error });
    }
    const circuitRow = resolved.circuit;

    const { data: rawTimings, error: timingsError } = await req.supabase
      .from('vehicle_timings')
      .select('id, vehicle_id, circuit_id, circuit, lane, best_lap_time, best_lap_timestamp, laps, consistency_score, average_time_timestamp')
      .eq('vehicle_id', id)
      .order('timing_date', { ascending: false })
      .limit(100);

    if (timingsError) {
      return res.status(500).json({ error: timingsError.message });
    }

    const { timings: filtered, laneFallback } = resolveBaselineTimings(rawTimings || [], {
      circuit_id,
      circuitName: circuitRow.name,
      lane,
    });

    const sorted = sortTimingsByBestLap(filtered);
    const best = sorted[0];
    const bestLapSeconds = best ? bestLapSecondsFromTimingRow(best) : null;

    const consistencyScores = filtered
      .map((t) => (t.consistency_score != null ? Number(t.consistency_score) : null))
      .filter((v) => v != null && !Number.isNaN(v));
    const avgConsistency =
      consistencyScores.length > 0
        ? consistencyScores.reduce((a, b) => a + b, 0) / consistencyScores.length
        : null;

    const avgLapSeconds =
      filtered.length > 0
        ? filtered
            .map((t) => bestLapSecondsFromTimingRow(t))
            .filter((s) => Number.isFinite(s))
            .reduce((a, b, _, arr) => a + b / arr.length, 0)
        : null;

    res.json({
      best_lap_seconds: bestLapSeconds,
      best_lap_time: bestLapSeconds != null ? formatSecondsToLapTime(bestLapSeconds) : null,
      timings_count: filtered.length,
      lane_fallback: laneFallback,
      consistency_score: best?.consistency_score ?? avgConsistency,
      average_lap_seconds: avgLapSeconds,
    });
  } catch (err) {
    console.error('Error en GET /vehicles/:id/training-baseline:', err);
    res.status(500).json({ error: err.message });
  }
});

// Metas de entrenamiento por vehículo
router.get('/:id/training-goals', async (req, res) => {
  try {
    const { id } = req.params;
    const { data: vehicle, error: vErr } = await req.supabase
      .from('vehicles')
      .select('id')
      .eq('id', id)
      .eq('user_id', req.user.id)
      .single();
    if (vErr || !vehicle) return res.status(404).json({ error: 'Vehículo no encontrado' });

    const { data: goals, error } = await req.supabase
      .from('training_goals')
      .select('*, circuits(name)')
      .eq('vehicle_id', id)
      .eq('user_id', req.user.id)
      .order('created_at', { ascending: false });

    if (error) return res.status(500).json({ error: error.message });

    const { data: timings } = await req.supabase
      .from('vehicle_timings')
      .select('id, vehicle_id, circuit_id, lane, best_lap_time, best_lap_timestamp, consistency_score, timing_date')
      .eq('vehicle_id', id)
      .order('timing_date', { ascending: false })
      .limit(100);

    const enriched = (goals || []).map((g) => ({
      ...g,
      progress: evaluateGoalProgress(g, timings || []),
    }));

    res.json({ goals: enriched });
  } catch (err) {
    console.error('GET /vehicles/:id/training-goals:', err);
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/training-goals', async (req, res) => {
  try {
    const { id } = req.params;
    const { circuit_id, lane, goal_type, target_value } = req.body;

    if (!circuit_id || !goal_type || target_value == null) {
      return res.status(400).json({ error: 'circuit_id, goal_type y target_value son requeridos' });
    }
    if (goal_type !== 'lap_time' && goal_type !== 'consistency') {
      return res.status(400).json({ error: 'goal_type debe ser lap_time o consistency' });
    }
    const targetNum = Number(target_value);
    if (!Number.isFinite(targetNum) || targetNum <= 0) {
      return res.status(400).json({ error: 'target_value debe ser un número positivo' });
    }

    const { data: vehicle, error: vErr } = await req.supabase
      .from('vehicles')
      .select('id')
      .eq('id', id)
      .eq('user_id', req.user.id)
      .single();
    if (vErr || !vehicle) return res.status(404).json({ error: 'Vehículo no encontrado' });

    const resolved = await resolveCircuitForTiming(req.supabase, req.user.id, circuit_id);
    if (!resolved.ok) {
      return res.status(resolved.status).json({ error: resolved.error });
    }

    const row = {
      user_id: req.user.id,
      vehicle_id: id,
      circuit_id,
      lane: lane != null && String(lane).trim() !== '' ? String(lane).trim() : null,
      goal_type,
      target_value: targetNum,
      active: true,
    };

    const { data, error } = await req.supabase
      .from('training_goals')
      .insert([row])
      .select('*, circuits(name)')
      .single();

    if (error) {
      if (error.code === '23505') {
        return res.status(409).json({ error: 'Ya existe una meta activa para este vehículo/circuito/carril/tipo' });
      }
      return res.status(500).json({ error: error.message });
    }

    res.status(201).json(data);
  } catch (err) {
    console.error('POST /vehicles/:id/training-goals:', err);
    res.status(500).json({ error: err.message });
  }
});

// Obtener los tiempos de vuelta de un vehículo
router.get('/:id/timings', async (req, res) => {
  try {
    const { id } = req.params;
    
    // Verificar que el vehículo pertenece al usuario
    const { data: existingVehicle, error: checkError } = await req.supabase
      .from('vehicles')
      .select('id')
      .eq('id', id)
      .eq('user_id', req.user.id)
      .single();
    if (checkError || !existingVehicle) {
      return res.status(404).json({ error: 'Vehículo no encontrado' });
    }

    // Obtener los tiempos ordenados por fecha descendente
    const { data: timings, error: timingsError } = await req.supabase
      .from('vehicle_timings')
      .select('*')
      .eq('vehicle_id', id)
      .order('timing_date', { ascending: false });

    if (timingsError) {
      return res.status(500).json({ error: timingsError.message });
    }

    // Enriquecer con has_laps (paginado: evita límite 1000 filas de PostgREST)
    const timingIds = (timings || []).map(t => t.id).filter(Boolean);
    const timingsWithLapsSet = await fetchTimingIdsWithLaps(req.supabase, timingIds);
    const enrichedTimings = (timings || []).map(t => ({
      ...t,
      has_laps: timingsWithLapsSet.has(t.id),
    }));

    res.json(enrichedTimings);
  } catch (err) {
    console.error('Error al obtener tiempos:', err);
    res.status(500).json({ error: err.message });
  }
});

// Crear un nuevo registro de tiempo
router.post('/:id/timings', async (req, res) => {
  try {
    const { id } = req.params;
    const { 
      best_lap_time, 
      total_time, 
      laps, 
      average_time, 
      lane, 
      timing_date,
      best_lap_timestamp,
      total_time_timestamp,
      average_time_timestamp,
      circuit,
      circuit_id,
      supply_voltage_volts,
    } = req.body;

    // Verificar que el vehículo pertenece al usuario y obtener scale_factor
    const { data: existingVehicle, error: checkError } = await req.supabase
      .from('vehicles')
      .select('id, scale_factor')
      .eq('id', id)
      .eq('user_id', req.user.id)
      .single();
    if (checkError || !existingVehicle) {
      return res.status(404).json({ error: 'Vehículo no encontrado' });
    }

    // Obtener componentes de serie y modificaciones actuales
    const { data: specs, error: specsError } = await req.supabase
      .from('technical_specs')
      .select('id, is_modification')
      .eq('vehicle_id', id);
    if (specsError) {
      return res.status(500).json({ error: specsError.message });
    }
    const specIds = specs.map(s => s.id);
    let componentsSnapshot = [];
    if (specIds.length > 0) {
      const { data: comps, error: compsError } = await req.supabase
        .from('components')
        .select('*')
        .in('tech_spec_id', specIds);
      if (!compsError && comps) {
        componentsSnapshot = comps;
      }
    }

    // Resolver circuito: circuit_id tiene prioridad
  let circuitToStore = circuit;
    let circuitIdToStore = null;
    let circuitLaneLengths = [];
    if (circuit_id) {
      const resolved = await resolveCircuitForTiming(req.supabase, req.user.id, circuit_id);
      if (resolved.ok) {
        const circuitRow = resolved.circuit;
        circuitIdToStore = circuitRow.id;
        circuitToStore = circuitRow.name;
        circuitLaneLengths = Array.isArray(circuitRow.lane_lengths) ? circuitRow.lane_lengths : [];
      }
    }

    // Calcular distancia y velocidad si hay circuito, carril y longitud
    const scaleFactor = req.body.scale_factor ?? existingVehicle.scale_factor ?? DEFAULT_SCALE_FACTOR;
    const distanceSpeed = calculateDistanceAndSpeed({
      laps,
      lane,
      circuitLaneLengths,
      totalTimeSeconds: total_time_timestamp,
      bestLapSeconds: best_lap_timestamp,
      scaleFactor,
    });

    const insertData = {
      vehicle_id: id,
      best_lap_time,
      total_time,
      laps,
      average_time,
      lane,
      timing_date,
      best_lap_timestamp,
      total_time_timestamp,
      average_time_timestamp,
      circuit: circuitToStore,
      circuit_id: circuitIdToStore,
      setup_snapshot: JSON.stringify(componentsSnapshot),
      recorded_from: 'web',
      created_at: new Date().toISOString()
    };
    if (supply_voltage_volts !== undefined) {
      const pv = parseSupplyVoltageVolts(supply_voltage_volts);
      if (!pv.ok) {
        return res.status(400).json({ error: pv.error });
      }
      if (pv.volts != null) insertData.supply_voltage_volts = pv.volts;
    }
    if (distanceSpeed) {
      Object.assign(insertData, distanceSpeed);
    }

    // Crear el nuevo registro de tiempo con el snapshot
    const { data: timing, error: timingError } = await req.supabase
      .from('vehicle_timings')
      .insert([insertData])
      .select()
      .single();

    if (timingError) {
      return res.status(500).json({ error: timingError.message });
    }

    // Actualizar odómetro del vehículo
    try {
      await updateVehicleOdometer(req.supabase, id);
    } catch (odometerError) {
      console.warn('Error al actualizar odómetro:', odometerError);
    }

    // Actualizar posiciones del circuito si se especificó uno
    if (circuitToStore) {
      try {
        console.log(`Actualizando posiciones para el circuito: ${circuitToStore}`);
        const positionUpdate = await updatePositionsAfterNewTiming(circuitToStore, timing.id);
        
        if (positionUpdate.success) {
          console.log(`[OK] Posiciones actualizadas para el circuito: ${circuitToStore}`);
          // Enriquecer la respuesta con información de posiciones
          const enrichedTiming = {
            ...timing,
            position_updated: true,
            circuit_ranking: positionUpdate.ranking.find(r => r.vehicle_id === id)
          };
          res.status(201).json(enrichedTiming);
        } else {
          console.warn(`[WARN] No se pudieron actualizar las posiciones para el circuito: ${circuitToStore}`);
          res.status(201).json(timing);
        }
      } catch (positionError) {
        console.error(`[ERR] Error al actualizar posiciones para el circuito ${circuitToStore}:`, positionError);
        // Aún devolvemos el timing creado, pero sin información de posiciones
        res.status(201).json(timing);
      }
    } else {
      res.status(201).json(timing);
    }
  } catch (err) {
    console.error('Error al crear tiempo:', err);
    res.status(500).json({ error: err.message });
  }
});

// Actualizar un registro de tiempo
router.put('/:id/timings/:timingId', async (req, res) => {
  try {
    const { id, timingId } = req.params;
    const { 
      best_lap_time, 
      total_time, 
      laps, 
      average_time, 
      lane, 
      timing_date,
      best_lap_timestamp,
      total_time_timestamp,
      average_time_timestamp,
      circuit,
      circuit_id,
      supply_voltage_volts,
    } = req.body;

    // Verificar que el vehículo pertenece al usuario y obtener scale_factor
    const { data: existingVehicle, error: checkError } = await req.supabase
      .from('vehicles')
      .select('id, scale_factor')
      .eq('id', id)
      .eq('user_id', req.user.id)
      .single();
    if (checkError || !existingVehicle) {
      return res.status(404).json({ error: 'Vehículo no encontrado' });
    }

    if (supply_voltage_volts !== undefined) {
      const pv = parseSupplyVoltageVolts(supply_voltage_volts);
      if (!pv.ok) {
        return res.status(400).json({ error: pv.error });
      }
    }

    // Verificar que el tiempo existe y pertenece al vehículo
    const { data: existingTiming, error: timingCheckError } = await req.supabase
      .from('vehicle_timings')
      .select('*')
      .eq('id', timingId)
      .eq('vehicle_id', id)
      .single();
    if (timingCheckError || !existingTiming) {
      return res.status(404).json({ error: 'Registro de tiempo no encontrado' });
    }

    // Resolver circuito: circuit_id tiene prioridad
    let circuitToStore = circuit;
    let circuitIdToStore = existingTiming.circuit_id;
    let circuitLaneLengths = [];
    if (circuit_id !== undefined) {
      if (circuit_id) {
        const resolved = await resolveCircuitForTiming(req.supabase, req.user.id, circuit_id);
        if (resolved.ok) {
          const circuitRow = resolved.circuit;
          circuitIdToStore = circuitRow.id;
          circuitToStore = circuitRow.name;
          circuitLaneLengths = Array.isArray(circuitRow.lane_lengths) ? circuitRow.lane_lengths : [];
        }
      } else {
        circuitIdToStore = null;
        circuitToStore = null;
      }
    } else if (circuit !== undefined) {
      circuitToStore = circuit;
      circuitIdToStore = null;
    } else {
      circuitToStore = existingTiming.circuit;
      circuitIdToStore = existingTiming.circuit_id;
      if (circuitIdToStore) {
        const { data: circuitRow } = await req.supabase
          .from('circuits')
          .select('lane_lengths')
          .eq('id', circuitIdToStore)
          .single();
        if (circuitRow) {
          circuitLaneLengths = Array.isArray(circuitRow.lane_lengths) ? circuitRow.lane_lengths : [];
        }
      }
    }

    // Calcular distancia y velocidad
    const scaleFactor = req.body.scale_factor ?? existingVehicle.scale_factor ?? DEFAULT_SCALE_FACTOR;
    const distanceSpeed = calculateDistanceAndSpeed({
      laps,
      lane,
      circuitLaneLengths,
      totalTimeSeconds: total_time_timestamp,
      bestLapSeconds: best_lap_timestamp,
      scaleFactor,
    });

    // Detectar si hubo cambios que requieren recálculo de posiciones
    const previousCircuit = existingTiming.circuit;
    const newCircuit = circuitToStore;
    const previousBestLap = existingTiming.best_lap_time;
    const newBestLap = best_lap_time;
    const previousLane = existingTiming.lane;
    const newLane = lane;
    const previousLaps = existingTiming.laps;
    const newLaps = laps;

    // Determinar si necesitamos recalcular posiciones
    const needsPositionUpdate = (
      previousBestLap !== newBestLap ||  // Cambió el mejor tiempo de vuelta
      previousLane !== newLane ||        // Cambió el carril
      previousLaps !== newLaps ||        // Cambió el número de vueltas
      previousCircuit !== newCircuit     // Cambió el circuito
    );

    console.log(`Actualizando tiempo ${timingId}:`, {
      previousBestLap,
      newBestLap,
      previousCircuit,
      newCircuit,
      previousLane,
      newLane,
      previousLaps,
      newLaps,
      needsPositionUpdate
    });

    // Actualizar el registro
    const updatePayload = {
      best_lap_time,
      total_time,
      laps,
      average_time,
      lane,
      timing_date,
      best_lap_timestamp,
      total_time_timestamp,
      average_time_timestamp,
      circuit: circuitToStore,
      circuit_id: circuitIdToStore
    };
    if (supply_voltage_volts !== undefined) {
      const pv = parseSupplyVoltageVolts(supply_voltage_volts);
      updatePayload.supply_voltage_volts = pv.volts;
    }
    if (distanceSpeed) {
      Object.assign(updatePayload, distanceSpeed);
    } else {
      // Limpiar campos si no se puede calcular
      updatePayload.track_length_meters = null;
      updatePayload.total_distance_meters = null;
      updatePayload.avg_speed_kmh = null;
      updatePayload.avg_speed_scale_kmh = null;
      updatePayload.best_lap_speed_kmh = null;
      updatePayload.best_lap_speed_scale_kmh = null;
    }
    const { data: updatedTiming, error: updateError } = await req.supabase
      .from('vehicle_timings')
      .update(updatePayload)
      .eq('id', timingId)
      .select()
      .single();

    if (updateError) {
      return res.status(500).json({ error: updateError.message });
    }

    // Actualizar odómetro del vehículo
    try {
      await updateVehicleOdometer(req.supabase, id);
    } catch (odometerError) {
      console.warn('Error al actualizar odómetro:', odometerError);
    }

    // Recalcular posiciones si es necesario
    if (needsPositionUpdate) {
      console.log(`Recalculando posiciones debido a cambios en el tiempo...`);
      
      // Si cambió de circuito, actualizar ambos circuitos
      const circuitsToUpdate = new Set();
      if (previousCircuit) circuitsToUpdate.add(previousCircuit);
      if (newCircuit) circuitsToUpdate.add(newCircuit);

      let positionUpdates = [];
      
      for (const circuitToUpdate of circuitsToUpdate) {
        try {
          console.log(`Actualizando posiciones para el circuito: ${circuitToUpdate}`);
          const positionUpdate = await updatePositionsAfterNewTiming(circuitToUpdate, timingId);
          
          if (positionUpdate.success) {
            console.log(`[OK] Posiciones actualizadas para el circuito: ${circuitToUpdate}`);
            positionUpdates.push({
              circuit: circuitToUpdate,
              success: true,
              ranking: positionUpdate.ranking
            });
          } else {
            console.warn(`[WARN] No se pudieron actualizar las posiciones para el circuito: ${circuitToUpdate}`);
            positionUpdates.push({
              circuit: circuitToUpdate,
              success: false,
              error: positionUpdate.error
            });
          }
        } catch (positionError) {
          console.error(`[ERR] Error al actualizar posiciones para el circuito ${circuitToUpdate}:`, positionError);
          positionUpdates.push({
            circuit: circuitToUpdate,
            success: false,
            error: positionError.message
          });
        }
      }

      // Enriquecer la respuesta con información de posiciones
      const enrichedTiming = {
        ...updatedTiming,
        position_updated: positionUpdates.some(u => u.success),
        position_updates: positionUpdates,
        circuit_ranking: positionUpdates.find(u => u.circuit === newCircuit && u.success)?.ranking?.find(r => r.vehicle_id === id)
      };
      
      res.json(enrichedTiming);
    } else {
      console.log(`[INFO] No se requiere recálculo de posiciones para el tiempo ${timingId}`);
      res.json(updatedTiming);
    }

  } catch (err) {
    console.error('Error al actualizar tiempo:', err);
    res.status(500).json({ error: err.message });
  }
});

// Eliminar un registro de tiempo
router.delete('/:id/timings/:timingId', async (req, res) => {
  try {
    const { id, timingId } = req.params;

    // Verificar que el vehículo pertenece al usuario
    const { data: existingVehicle, error: checkError } = await req.supabase
      .from('vehicles')
      .select('id')
      .eq('id', id)
      .eq('user_id', req.user.id)
      .single();
    if (checkError || !existingVehicle) {
      return res.status(404).json({ error: 'Vehículo no encontrado' });
    }

    // Verificar que el tiempo existe y pertenece al vehículo
    const { data: existingTiming, error: timingCheckError } = await req.supabase
      .from('vehicle_timings')
      .select('*')
      .eq('id', timingId)
      .eq('vehicle_id', id)
      .single();
    if (timingCheckError || !existingTiming) {
      return res.status(404).json({ error: 'Registro de tiempo no encontrado' });
    }

    // Guardar información del circuito antes de eliminar
    const deletedCircuit = existingTiming.circuit;

    // Eliminar el registro
    const { error: deleteError } = await req.supabase
      .from('vehicle_timings')
      .delete()
      .eq('id', timingId);

    if (deleteError) {
      return res.status(500).json({ error: deleteError.message });
    }

    // Actualizar odómetro del vehículo
    try {
      await updateVehicleOdometer(req.supabase, id);
    } catch (odometerError) {
      console.warn('Error al actualizar odómetro:', odometerError);
    }

    // Recalcular posiciones si el tiempo eliminado tenía circuito
    if (deletedCircuit) {
      try {
        console.log(`Recalculando posiciones después de eliminar tiempo en circuito: ${deletedCircuit}`);
        const positionUpdate = await updatePositionsAfterNewTiming(deletedCircuit, null);
        
        if (positionUpdate.success) {
          console.log(`[OK] Posiciones recalculadas para el circuito: ${deletedCircuit}`);
          res.json({ 
            message: 'Registro de tiempo eliminado correctamente',
            position_updated: true,
            circuit: deletedCircuit
          });
        } else {
          console.warn(`[WARN] No se pudieron recalcular las posiciones para el circuito: ${deletedCircuit}`);
          res.json({ message: 'Registro de tiempo eliminado correctamente' });
        }
      } catch (positionError) {
        console.error(`[ERR] Error al recalcular posiciones para el circuito ${deletedCircuit}:`, positionError);
        // Aún devolvemos éxito en la eliminación, pero sin actualización de posiciones
        res.json({ message: 'Registro de tiempo eliminado correctamente' });
      }
    } else {
      res.json({ message: 'Registro de tiempo eliminado correctamente' });
    }

  } catch (err) {
    console.error('Error al eliminar tiempo:', err);
    res.status(500).json({ error: err.message });
  }
});

function normalizePalmaresDate(val) {
  if (val == null || val === '') return null;
  const s = String(val).trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  return s;
}

function normalizePalmaresPosition(val) {
  if (val == null || val === '') return null;
  const n = parseInt(String(val).trim(), 10);
  if (!Number.isFinite(n) || n < 1) return null;
  return n;
}

function normalizePalmaresText(val) {
  if (val == null) return null;
  const s = String(val).trim();
  return s === '' ? null : s;
}

function sortPalmaresEntries(entries) {
  return [...entries].sort((a, b) => {
    const dateA = a.event_date || '';
    const dateB = b.event_date || '';
    if (dateA !== dateB) return dateB.localeCompare(dateA);
    const createdA = a.created_at || '';
    const createdB = b.created_at || '';
    return createdB.localeCompare(createdA);
  });
}

async function assertVehicleOwnedByUser(supabase, vehicleId, userId) {
  const { data, error } = await supabase
    .from('vehicles')
    .select('id')
    .eq('id', vehicleId)
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  return !!data;
}

async function fetchLeaguePalmaresEntries(supabase, vehicleId) {
  const { computeLeagueStandings } = require('../lib/leagueStandings');

  const { data: leagueParticipants, error } = await supabase
    .from('league_participants')
    .select(`
      id,
      name,
      league_id,
      leagues ( id, name, status, created_at )
    `)
    .eq('vehicle_id', vehicleId);

  if (error) throw error;

  const entries = [];
  const seenLeagues = new Set();

  for (const lp of leagueParticipants || []) {
    const league = lp.leagues;
    if (!league?.id || league.status !== 'closed' || seenLeagues.has(league.id)) continue;
    seenLeagues.add(league.id);

    try {
      const result = await computeLeagueStandings(supabase, league.id);
      const standing = (result.standings || []).find(
        (s) => s.league_participant_id === lp.id || s.name === lp.name,
      );
      if (!standing) continue;

      entries.push({
        id: `league-${league.id}`,
        source: 'system',
        competition_name: league.name,
        event_date: league.created_at ? String(league.created_at).slice(0, 10) : null,
        position: standing.position,
        category: 'Liga',
        notes: standing.total_points != null ? `${standing.total_points} pts` : null,
        competition_id: null,
        league_id: league.id,
        league_position: standing.position,
        participant_id: null,
        driver_name: lp.name || null,
        team_name: null,
        circuit_name: null,
        competition_status: league.status,
        created_at: league.created_at || null,
      });
    } catch {
      // omitir ligas con error de cálculo
    }
  }

  return entries;
}

async function fetchSystemPalmaresEntries(supabase, vehicleId) {
  const { data, error } = await supabase
    .from('competition_participants')
    .select(`
      id,
      driver_name,
      team_name,
      category_id,
      competition_id,
      created_at,
      competitions (
        id,
        name,
        circuit_name,
        status,
        created_at
      ),
      competition_categories (
        name
      )
    `)
    .eq('vehicle_id', vehicleId)
    .order('created_at', { ascending: false });

  if (error) throw error;

  const competitionEntries = (data || []).map((row) => {
    const comp = row.competitions || {};
    const categoryName = row.competition_categories?.name || null;
    return {
      id: row.id,
      source: 'system',
      competition_name: comp.name || 'Competición',
      event_date: comp.created_at ? String(comp.created_at).slice(0, 10) : null,
      position: null,
      category: categoryName,
      notes: null,
      competition_id: comp.id || row.competition_id || null,
      league_id: null,
      league_position: null,
      participant_id: row.id,
      driver_name: row.driver_name || null,
      team_name: row.team_name || null,
      circuit_name: comp.circuit_name || null,
      competition_status: comp.status || null,
      created_at: row.created_at || comp.created_at || null,
    };
  });

  const leagueEntries = await fetchLeaguePalmaresEntries(supabase, vehicleId);
  return [...competitionEntries, ...leagueEntries];
}

async function fetchManualPalmaresEntries(supabase, vehicleId, userId) {
  const { data, error } = await supabase
    .from('vehicle_palmares')
    .select('*')
    .eq('vehicle_id', vehicleId)
    .eq('user_id', userId)
    .order('event_date', { ascending: false, nullsFirst: false })
    .order('created_at', { ascending: false });

  if (error) throw error;

  return (data || []).map((row) => ({
    id: row.id,
    source: 'manual',
    competition_name: row.competition_name,
    event_date: row.event_date,
    position: row.position,
    category: row.category,
    notes: row.notes,
    competition_id: row.competition_id,
    created_at: row.created_at,
    updated_at: row.updated_at,
  }));
}

function buildPalmaresPayload(body) {
  const competition_name = normalizePalmaresText(body.competition_name);
  if (!competition_name) {
    return { error: 'competition_name es requerido' };
  }

  const event_date = normalizePalmaresDate(body.event_date);
  if (body.event_date != null && body.event_date !== '' && !event_date) {
    return { error: 'event_date debe ser YYYY-MM-DD' };
  }

  const position = normalizePalmaresPosition(body.position);
  if (body.position != null && body.position !== '' && position == null) {
    return { error: 'position debe ser un entero mayor o igual a 1' };
  }

  const competition_id = normalizePalmaresText(body.competition_id);

  return {
    payload: {
      competition_name,
      event_date,
      position,
      category: normalizePalmaresText(body.category),
      notes: normalizePalmaresText(body.notes),
      competition_id: competition_id || null,
    },
  };
}

// Palmarés del vehículo (manual + competiciones del sistema)
router.get('/:id/palmares', async (req, res) => {
  try {
    const { id } = req.params;
    const owned = await assertVehicleOwnedByUser(req.supabase, id, req.user.id);
    if (!owned) {
      return res.status(404).json({ error: 'Vehículo no encontrado' });
    }

    const [manualEntries, systemEntries] = await Promise.all([
      fetchManualPalmaresEntries(req.supabase, id, req.user.id),
      fetchSystemPalmaresEntries(req.supabase, id),
    ]);

    res.json(sortPalmaresEntries([...manualEntries, ...systemEntries]));
  } catch (err) {
    console.error('Error al obtener palmarés:', err);
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/palmares', async (req, res) => {
  try {
    const { id } = req.params;
    const owned = await assertVehicleOwnedByUser(req.supabase, id, req.user.id);
    if (!owned) {
      return res.status(404).json({ error: 'Vehículo no encontrado' });
    }

    const built = buildPalmaresPayload(req.body);
    if (built.error) {
      return res.status(400).json({ error: built.error });
    }

    const { data, error } = await req.supabase
      .from('vehicle_palmares')
      .insert([{
        vehicle_id: id,
        user_id: req.user.id,
        ...built.payload,
      }])
      .select('*')
      .single();

    if (error) {
      console.error('Error al crear entrada de palmarés:', error);
      return res.status(500).json({ error: error.message });
    }

    res.status(201).json({
      id: data.id,
      source: 'manual',
      competition_name: data.competition_name,
      event_date: data.event_date,
      position: data.position,
      category: data.category,
      notes: data.notes,
      competition_id: data.competition_id,
      created_at: data.created_at,
      updated_at: data.updated_at,
    });
  } catch (err) {
    console.error('Error al crear entrada de palmarés:', err);
    res.status(500).json({ error: err.message });
  }
});

router.put('/:id/palmares/:entryId', async (req, res) => {
  try {
    const { id, entryId } = req.params;
    const owned = await assertVehicleOwnedByUser(req.supabase, id, req.user.id);
    if (!owned) {
      return res.status(404).json({ error: 'Vehículo no encontrado' });
    }

    const { data: existing, error: existingError } = await req.supabase
      .from('vehicle_palmares')
      .select('id')
      .eq('id', entryId)
      .eq('vehicle_id', id)
      .eq('user_id', req.user.id)
      .maybeSingle();

    if (existingError) {
      return res.status(500).json({ error: existingError.message });
    }
    if (!existing) {
      return res.status(404).json({ error: 'Entrada de palmarés no encontrada' });
    }

    const built = buildPalmaresPayload(req.body);
    if (built.error) {
      return res.status(400).json({ error: built.error });
    }

    const { data, error } = await req.supabase
      .from('vehicle_palmares')
      .update({
        ...built.payload,
        updated_at: new Date().toISOString(),
      })
      .eq('id', entryId)
      .eq('vehicle_id', id)
      .eq('user_id', req.user.id)
      .select('*')
      .single();

    if (error) {
      console.error('Error al actualizar entrada de palmarés:', error);
      return res.status(500).json({ error: error.message });
    }

    res.json({
      id: data.id,
      source: 'manual',
      competition_name: data.competition_name,
      event_date: data.event_date,
      position: data.position,
      category: data.category,
      notes: data.notes,
      competition_id: data.competition_id,
      created_at: data.created_at,
      updated_at: data.updated_at,
    });
  } catch (err) {
    console.error('Error al actualizar entrada de palmarés:', err);
    res.status(500).json({ error: err.message });
  }
});

router.delete('/:id/palmares/:entryId', async (req, res) => {
  try {
    const { id, entryId } = req.params;
    const owned = await assertVehicleOwnedByUser(req.supabase, id, req.user.id);
    if (!owned) {
      return res.status(404).json({ error: 'Vehículo no encontrado' });
    }

    const { data: existing, error: existingError } = await req.supabase
      .from('vehicle_palmares')
      .select('id')
      .eq('id', entryId)
      .eq('vehicle_id', id)
      .eq('user_id', req.user.id)
      .maybeSingle();

    if (existingError) {
      return res.status(500).json({ error: existingError.message });
    }
    if (!existing) {
      return res.status(404).json({ error: 'Entrada de palmarés no encontrada' });
    }

    const { error } = await req.supabase
      .from('vehicle_palmares')
      .delete()
      .eq('id', entryId)
      .eq('vehicle_id', id)
      .eq('user_id', req.user.id);

    if (error) {
      console.error('Error al eliminar entrada de palmarés:', error);
      return res.status(500).json({ error: error.message });
    }

    res.json({ message: 'Entrada de palmarés eliminada correctamente' });
  } catch (err) {
    console.error('Error al eliminar entrada de palmarés:', err);
    res.status(500).json({ error: err.message });
  }
});

// Endpoint para generar y descargar la ficha técnica en PDF (solo propietario)
router.get('/:id/specs-pdf', async (req, res) => {
  try {
    const vehicleId = req.params.id;
    const { pdfBuffer, model } = await buildVehicleSpecsPdfBuffer(req.supabase, vehicleId, {
      userId: req.user.id,
    });
    res.setHeader('Content-Type', 'application/pdf');
    const filename = `${safeFilenamePart(model)}.pdf`.replace(/"/g, "'");
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(pdfBuffer);
  } catch (error) {
    if (error.statusCode === 404) {
      return res.status(404).json({ error: 'Vehículo no encontrado' });
    }
    res.status(500).json({ error: 'Error al generar la ficha técnica', details: error.message, stack: error.stack });
  }
});

// Endpoint para obtener las especificaciones técnicas de un vehículo
router.get('/:id/specs', async (req, res) => {
  try {
    // Primero verificamos que el vehículo pertenece al usuario
    const { data: vehicle, error: vehicleError } = await req.supabase
      .from('vehicles')
      .select('id')
      .eq('id', req.params.id)
      .eq('user_id', req.user.id)
      .single();

    if (vehicleError || !vehicle) {
      return res.status(404).json({ error: 'Vehículo no encontrado' });
    }

    // Obtenemos las especificaciones técnicas
    const { data: specs, error: specsError } = await req.supabase
      .from('technical_specs')
      .select('id, is_modification')
      .eq('vehicle_id', req.params.id);

    if (specsError) throw specsError;

    // Si no hay especificaciones, devolvemos array vacío
    if (!specs || specs.length === 0) {
      return res.json([]);
    }

    // Obtenemos los componentes asociados a las especificaciones
    const specIds = specs.map(s => s.id);
    const { data: components, error: componentsError } = await req.supabase
      .from('components')
      .select('*')
      .in('tech_spec_id', specIds);

    if (componentsError) throw componentsError;

    // Agrupamos los componentes por si son modificaciones o no
    const result = components.map(component => {
      const spec = specs.find(s => s.id === component.tech_spec_id);
      return {
        ...component,
        is_modification: spec?.is_modification || false
      };
    });

    res.json(result);
  } catch (error) {
    console.error('Error en /vehicles/:id/specs:', error);
    res.status(500).json({ error: error.message });
  }
});

// Endpoint para obtener las modificaciones de un vehículo
router.get('/:id/modifications', async (req, res) => {
  try {
    // Primero verificamos que el vehículo pertenece al usuario
    const { data: vehicle, error: vehicleError } = await req.supabase
      .from('vehicles')
      .select('id')
      .eq('id', req.params.id)
      .eq('user_id', req.user.id)
      .single();

    if (vehicleError || !vehicle) {
      return res.status(404).json({ error: 'Vehículo no encontrado' });
    }

    // Obtenemos las especificaciones técnicas que son modificaciones
    const { data: specs, error: specsError } = await req.supabase
      .from('technical_specs')
      .select('id')
      .eq('vehicle_id', req.params.id)
      .eq('is_modification', true);

    if (specsError) throw specsError;

    // Si no hay modificaciones, devolvemos array vacío
    if (!specs || specs.length === 0) {
      return res.json([]);
    }

    // Obtenemos los componentes asociados a las modificaciones
    const specIds = specs.map(s => s.id);
    const { data: components, error: componentsError } = await req.supabase
      .from('components')
      .select('*')
      .in('tech_spec_id', specIds);

    if (componentsError) throw componentsError;

    res.json(components || []);
  } catch (error) {
    console.error('Error en /vehicles/:id/modifications:', error);
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
  