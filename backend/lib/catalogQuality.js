'use strict';

/**
 * Control de calidad del catálogo. Solo apunta avisos en `slot_catalog_issues`: nunca cambia
 * una ficha. Los de datos se recalculan cada día; los de fotos, cuando la ficha cambia.
 */

const { attachAliasesToCatalogItems } = require('./catalogAliases');
const { findDataIssues } = require('./catalogIssueRules');
const { checkItemPhoto } = require('./catalogPhotoCheck');
const { countOnly, createPhotoRun, createQuery, httpError, imageForModel } = require('./catalogPhotoRun');
const { fetchRowsInOrder } = require('./catalogSearchStore');
const { fetchAll } = require('./catalogSnapshot');
const { openaiConfigured } = require('./openaiResponses');
const { chunkArray, POSTGREST_IN_FILTER_CHUNK } = require('./postgrestInFilter');
const { fetchSupabaseRangePage } = require('./supabaseRangePage');

const ISSUES = 'slot_catalog_issues';
const CHECKS = 'slot_catalog_photo_checks';
const KINDS = ['photo', 'duplicate', 'data'];
const UPSERT_CHUNK = 200;

const db = createQuery('20270102180000_catalog_news_and_quality.sql');
const { count, query } = db;
const keyOf = (issue) => `${issue.catalog_item_id}|${issue.kind}|${issue.issue_key}`;

/** Guarda los avisos nuevos y borra los que ya están arreglados. Los quitados a mano no vuelven. */
async function refreshDataIssues(sb, catalog) {
  const found = findDataIssues(catalog);
  const saved = await fetchAll(query, () => sb.from(ISSUES)
    .select('id, catalog_item_id, kind, issue_key').neq('kind', 'photo'));
  const foundKeys = new Set(found.map(keyOf));
  const savedKeys = new Set(saved.map(keyOf));
  const added = found.filter((issue) => !savedKeys.has(keyOf(issue)));
  const fixed = saved.filter((issue) => !foundKeys.has(keyOf(issue))).map((issue) => issue.id);
  for (const chunk of chunkArray(added, UPSERT_CHUNK)) {
    await query(sb.from(ISSUES).upsert(chunk, {
      onConflict: 'catalog_item_id,kind,issue_key', ignoreDuplicates: true,
    }));
  }
  for (const chunk of chunkArray(fixed, POSTGREST_IN_FILTER_CHUNK)) {
    await query(sb.from(ISSUES).delete().in('id', chunk));
  }
  return { found: found.length, added: added.length, fixed: fixed.length };
}

const photoProblem = async (sb, item) => checkItemPhoto(item, await imageForModel(sb, item.image_url));

const run = createPhotoRun({
  view: 'slot_catalog_photo_pending',
  label: 'catalogPhotos',
  counters: { flagged: 0, ok: 0 },
  db,
  work: async (sb, item) => {
    const detail = await photoProblem(sb, item);
    // Los avisos anteriores eran de otra foto o de otros datos.
    await query(sb.from(ISSUES).delete().eq('catalog_item_id', item.id).eq('kind', 'photo'));
    if (detail) {
      await query(sb.from(ISSUES).insert({
        catalog_item_id: item.id, kind: 'photo', issue_key: item.image_url, detail,
      }));
    }
    await query(sb.from(CHECKS).upsert({
      catalog_item_id: item.id,
      image_url: item.image_url,
      model_name: item.model_name,
      dorsal: item.dorsal || '',
      checked_at: new Date().toISOString(),
    }));
    return detail ? 'flagged' : 'ok';
  },
});

/** Fichas nuevas o cambiadas. No hace nada hasta que un administrador lance la primera revisión. */
async function runDailyPhotoCheck(sb) {
  if (!openaiConfigured()) return { skipped: 'no_key' };
  if (!(await count(sb.from(CHECKS).select('catalog_item_id', countOnly)))) return { skipped: 'never_run' };
  const { started, finished } = await run.start(sb);
  return started ? finished : { skipped: 'running' };
}

const previewPhotos = (sb) => run.preview(sb, async (_, item) => ({ detail: await photoProblem(sb, item) }));

async function qualityStatus(sb) {
  const open = (kind) => count(
    sb.from(ISSUES).select('id', countOnly).eq('kind', kind).eq('dismissed', false),
  );
  const [pending, checked, photo, duplicate, data] = await Promise.all([
    run.countPending(sb),
    count(sb.from(CHECKS).select('catalog_item_id', countOnly)),
    ...KINDS.map(open),
  ]);
  return {
    configured: openaiConfigured(), pending, checked, issues: { photo, duplicate, data }, run: run.status(),
  };
}

/** Avisos abiertos con la ficha completa, para poder editarla desde la lista. */
async function listIssues(sb, { kind, page = 1, limit = 24 }) {
  if (!KINDS.includes(kind)) throw httpError(400, 'Tipo de aviso desconocido');
  const buildQuery = ({ head = false } = {}) => sb.from(ISSUES)
    .select('id, catalog_item_id, other_item_id, kind, detail, created_at', { count: 'exact', head })
    .eq('kind', kind)
    .eq('dismissed', false)
    .order('created_at', { ascending: false })
    .order('id', { ascending: true });
  const { data, count: total } = await fetchSupabaseRangePage(buildQuery, { page, limit })
    .catch((e) => { throw db.toHttpError(e); });
  const ids = [...new Set(data.flatMap((row) => [row.catalog_item_id, row.other_item_id]).filter(Boolean))];
  const items = await attachAliasesToCatalogItems(sb, await fetchRowsInOrder(sb, '*', ids));
  const byId = new Map(items.map((item) => [item.id, item]));
  return {
    issues: data
      .map((row) => ({ ...row, item: byId.get(row.catalog_item_id), other: byId.get(row.other_item_id) ?? null }))
      .filter((row) => row.item),
    total,
  };
}

async function dismissIssue(sb, id) {
  const { data } = await query(sb.from(ISSUES).update({ dismissed: true }).eq('id', id).select('id'));
  if (!data.length) throw httpError(404, 'Este aviso ya no existe');
}

/** La ficha se acaba de corregir. Si sigue mal, el aviso vuelve en la siguiente revisión. */
async function clearIssue(sb, id) {
  await query(sb.from(ISSUES).delete().eq('id', id));
}

module.exports = {
  clearIssue,
  dismissIssue,
  listIssues,
  previewPhotos,
  qualityStatus,
  refreshDataIssues,
  runDailyPhotoCheck,
  startPhotoCheck: run.start,
  stopPhotoCheck: run.stop,
};
