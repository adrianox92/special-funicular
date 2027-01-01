'use strict';

/**
 * Rellena `spec_color` en las fichas del catálogo que tienen foto y no tienen color.
 * Nunca cambia un color que ya esté puesto. Lo analizado se apunta en `slot_catalog_color_scans`.
 */

const { colorVisionConfigured, detectCarColor } = require('./catalogColorVision');
const {
  CATALOG_IMAGES_BUCKET,
  catalogStoragePathFromPublicUrl,
  withThumbSuffix,
} = require('./catalogImageStorage');
const { PROVIDER_R2, getR2Object, providerForUrl } = require('./imageObjectStorage');
const { processVehicleImageBuffer } = require('./processVehicleImageBuffer');
const { fetchRowsInOrder } = require('./catalogSearchStore');
const { fetchSupabaseRangePage } = require('./supabaseRangePage');

const PENDING_VIEW = 'slot_catalog_color_pending';
const SCANS_TABLE = 'slot_catalog_color_scans';
const PAGE_SIZE = 200;
const CONCURRENCY = 4;
const MAX_ERRORS_IN_A_ROW = 15;
const IMAGE_EDGE_PX = 512;
const RESULT_SELECT = 'id, reference, manufacturer, model_name, image_url, spec_color';

const idleState = () => ({
  running: false, total: 0, done: 0, filled: 0, unclear: 0, errors: 0, error: null, finishedAt: null,
});
let state = idleState();
let stopRequested = false;

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

function dbError(error) {
  if (['42P01', 'PGRST205'].includes(error.code)) {
    return httpError(503, 'Falta aplicar la migración 20270102100000_catalog_color_scans.sql en Supabase');
  }
  return httpError(500, error.message || 'Error de base de datos');
}

async function query(builder) {
  const result = await builder;
  if (result.error) throw dbError(result.error);
  return result;
}

const count = async (builder) => (await query(builder)).count || 0;
const countOnly = { count: 'exact', head: true };
const countPending = (sb) => count(sb.from(PENDING_VIEW).select('id', countOnly));

function requireVision() {
  if (!colorVisionConfigured()) throw httpError(503, 'Falta OPENAI_API_KEY en el servidor');
}

async function readObject(sb, provider, path) {
  if (provider === PROVIDER_R2) return getR2Object(CATALOG_IMAGES_BUCKET, path);
  const { data, error } = await sb.storage.from(CATALOG_IMAGES_BUCKET).download(path);
  if (error || !data) return null;
  return { buffer: Buffer.from(await data.arrayBuffer()), contentType: data.type };
}

/** La miniatura basta y pesa poco; sin ella, el original reducido. Una foto externa va por su URL. */
async function imageForModel(sb, imageUrl) {
  const path = catalogStoragePathFromPublicUrl(imageUrl);
  if (!path) return imageUrl;
  const provider = providerForUrl(imageUrl);
  let image = await readObject(sb, provider, withThumbSuffix(path));
  if (!image) {
    const original = await readObject(sb, provider, path);
    if (!original) throw new Error('No se encuentra la foto');
    image = await processVehicleImageBuffer(original.buffer, original.contentType, { maxEdgePx: IMAGE_EDGE_PX });
  }
  return `data:${image.contentType};base64,${image.buffer.toString('base64')}`;
}

async function detectItemColor(sb, item) {
  const name = [item.manufacturer, item.model_name].filter(Boolean).join(' ');
  return detectCarColor({ imageUrl: await imageForModel(sb, item.image_url), name });
}

/** @returns {Promise<boolean>} false si mientras tanto alguien ha puesto el color o cambiado la foto */
async function saveResult(sb, item, color) {
  const now = new Date().toISOString();
  if (color) {
    const { data } = await query(
      sb.from('slot_catalog_items')
        .update({ spec_color: color, updated_at: now })
        .eq('id', item.id)
        .eq('image_url', item.image_url)
        .is('spec_color', null)
        .select('id'),
    );
    if (!data.length) return false;
  }
  await query(
    sb.from(SCANS_TABLE).upsert({ catalog_item_id: item.id, image_url: item.image_url, color, scanned_at: now }),
  );
  return true;
}

/** Reparte `items` entre varias tareas. `work` devuelve false para no seguir. */
async function inParallel(items, work) {
  let next = 0;
  let go = true;
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (go && next < items.length) {
      const item = items[next];
      next += 1;
      if ((await work(item)) === false) go = false;
    }
  }));
  return go;
}

async function fillAll(sb) {
  let errorsInARow = 0;
  const work = async (item) => {
    if (stopRequested) return false;
    try {
      const color = await detectItemColor(sb, item);
      if (await saveResult(sb, item, color)) state[color ? 'filled' : 'unclear'] += 1;
      errorsInARow = 0;
    } catch (e) {
      state.errors += 1;
      errorsInARow += 1;
      console.warn('[catalogColors]', item.reference, e.message);
      if (e.fatal || e.status || errorsInARow >= MAX_ERRORS_IN_A_ROW) {
        state.error = e.message;
        return false;
      }
    } finally {
      state.done += 1;
    }
    return true;
  };

  // Se avanza por id: una ficha que falla sigue pendiente, pero no se repite en esta pasada.
  for (let after = null; ;) {
    let page = sb.from(PENDING_VIEW).select('*').order('id', { ascending: true }).limit(PAGE_SIZE);
    if (after) page = page.gt('id', after);
    const { data } = await query(page);
    if (!data.length || !(await inParallel(data, work))) return;
    after = data[data.length - 1].id;
  }
}

/**
 * Empieza a rellenar en segundo plano. `finished` se cumple al terminar y nunca falla.
 * @returns {Promise<{ started: boolean, finished?: Promise<object> }>}
 */
async function startColorFill(sb) {
  requireVision();
  if (state.running) return { started: false };
  state = { ...idleState(), running: true };
  stopRequested = false;
  try {
    state.total = await countPending(sb);
  } catch (e) {
    state = idleState();
    throw e;
  }
  const finished = fillAll(sb)
    .catch((e) => { state.error = e.message; })
    .then(() => {
      state.running = false;
      state.finishedAt = new Date().toISOString();
      console.log('[catalogColors] done', state);
      return state;
    });
  return { started: true, finished };
}

function stopColorFill() {
  stopRequested = true;
}

/**
 * Pasada diaria para las fichas nuevas. No hace nada hasta que un administrador haya
 * lanzado la primera desde el panel, después de ver una prueba.
 */
async function runDailyColorFill(sb) {
  if (!colorVisionConfigured()) return { skipped: 'no_key' };
  if (!(await count(sb.from(SCANS_TABLE).select('catalog_item_id', countOnly)))) {
    return { skipped: 'never_run' };
  }
  const { started, finished } = await startColorFill(sb);
  return started ? finished : { skipped: 'running' };
}

/** Analiza unas cuantas fichas pendientes al azar, sin guardar nada. */
async function previewColors(sb, size = 12) {
  requireVision();
  const total = await countPending(sb);
  const offset = Math.floor(Math.random() * Math.max(1, total - size + 1));
  const { data } = await query(
    sb.from(PENDING_VIEW).select('*').order('id', { ascending: true }).range(offset, offset + size - 1),
  );
  const results = new Map();
  await inParallel(data, async (item) => {
    try {
      results.set(item.id, { color: await detectItemColor(sb, item) });
    } catch (e) {
      if (e.fatal) throw httpError(502, e.message);
      results.set(item.id, { color: null, error: e.message });
    }
  });
  return data.map((item) => ({ ...item, ...results.get(item.id) }));
}

async function colorFillStatus(sb) {
  const scans = () => sb.from(SCANS_TABLE).select('catalog_item_id', countOnly);
  const [pending, filled, unclear] = await Promise.all([
    countPending(sb),
    count(scans().not('color', 'is', null)),
    count(scans().is('color', null)),
  ]);
  return { configured: colorVisionConfigured(), pending, filled, unclear, run: state };
}

/** Últimas fichas analizadas: con color puesto (`filled`) o sin color claro. */
async function listColorResults(sb, { filled = true, page = 1, limit = 24 } = {}) {
  const buildQuery = ({ head = false } = {}) => {
    const scans = sb.from(SCANS_TABLE).select('catalog_item_id, color', { count: 'exact', head });
    return (filled ? scans.not('color', 'is', null) : scans.is('color', null))
      .order('scanned_at', { ascending: false })
      .order('catalog_item_id', { ascending: true });
  };
  const { data, count: total } = await fetchSupabaseRangePage(buildQuery, { page, limit })
    .catch((e) => { throw dbError(e); });
  const colors = new Map(data.map((scan) => [scan.catalog_item_id, scan.color]));
  const rows = await fetchRowsInOrder(sb, RESULT_SELECT, [...colors.keys()]);
  return { items: rows.map((row) => ({ ...row, color: colors.get(row.id) })), total };
}

/** Quita el color que puso el análisis. No vuelve a proponerse mientras la ficha tenga esa foto. */
async function undoColor(sb, itemId) {
  const { data: scan } = await query(
    sb.from(SCANS_TABLE).select('color').eq('catalog_item_id', itemId).maybeSingle(),
  );
  if (!scan?.color) throw httpError(404, 'Esta ficha no tiene un color puesto por la foto');
  const { data } = await query(
    sb.from('slot_catalog_items')
      .update({ spec_color: null, updated_at: new Date().toISOString() })
      .eq('id', itemId)
      .eq('spec_color', scan.color)
      .select('id'),
  );
  if (!data.length) throw httpError(409, 'El color de esta ficha se ha cambiado a mano después');
  await query(sb.from(SCANS_TABLE).update({ color: null }).eq('catalog_item_id', itemId));
}

module.exports = {
  colorFillStatus,
  listColorResults,
  previewColors,
  runDailyColorFill,
  startColorFill,
  stopColorFill,
  undoColor,
};
