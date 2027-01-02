'use strict';

/**
 * Rellena `spec_color` en las fichas del catálogo que tienen foto y no tienen color.
 * Nunca cambia un color que ya esté puesto. Lo analizado se apunta en `slot_catalog_color_scans`.
 */

const { colorVisionConfigured, detectCarColor } = require('./catalogColorVision');
const { countOnly, createPhotoRun, createQuery, httpError, imageForModel } = require('./catalogPhotoRun');
const { fetchRowsInOrder } = require('./catalogSearchStore');
const { fetchSupabaseRangePage } = require('./supabaseRangePage');

const SCANS_TABLE = 'slot_catalog_color_scans';
const RESULT_SELECT = 'id, reference, manufacturer, model_name, image_url, spec_color';

const db = createQuery('20270102100000_catalog_color_scans.sql');
const { count, query } = db;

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

const run = createPhotoRun({
  view: 'slot_catalog_color_pending',
  label: 'catalogColors',
  counters: { filled: 0, unclear: 0 },
  db,
  configured: colorVisionConfigured,
  work: async (sb, item) => {
    const color = await detectItemColor(sb, item);
    if (!(await saveResult(sb, item, color))) return null;
    return color ? 'filled' : 'unclear';
  },
});

/**
 * Pasada diaria para las fichas nuevas. No hace nada hasta que un administrador haya
 * lanzado la primera desde el panel, después de ver una prueba.
 */
async function runDailyColorFill(sb) {
  if (!colorVisionConfigured()) return { skipped: 'no_key' };
  if (!(await count(sb.from(SCANS_TABLE).select('catalog_item_id', countOnly)))) {
    return { skipped: 'never_run' };
  }
  const { started, finished } = await run.start(sb);
  return started ? finished : { skipped: 'running' };
}

const previewColors = (sb) => run.preview(sb, async (_, item) => ({ color: await detectItemColor(sb, item) }));

async function colorFillStatus(sb) {
  const scans = () => sb.from(SCANS_TABLE).select('catalog_item_id', countOnly);
  const [pending, filled, unclear] = await Promise.all([
    run.countPending(sb),
    count(scans().not('color', 'is', null)),
    count(scans().is('color', null)),
  ]);
  return { configured: colorVisionConfigured(), pending, filled, unclear, run: run.status() };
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
    .catch((e) => { throw db.toHttpError(e); });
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
  startColorFill: run.start,
  stopColorFill: run.stop,
  undoColor,
};
