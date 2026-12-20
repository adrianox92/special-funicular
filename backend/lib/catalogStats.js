'use strict';

/**
 * Totales públicos del catálogo para el homepage («9.600+ referencias»).
 * Se redondean hacia abajo a la centena para que el «+» siga siendo cierto.
 */

const CATALOG_STATS_TTL_MS = 30 * 60 * 1000;
const CATALOG_VIEW = 'slot_catalog_items_with_ratings';

let cache = { at: 0, stats: null };

function floorToHundred(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return 0;
  return Math.floor(v / 100) * 100;
}

async function countRows(query) {
  const { count, error } = await query;
  if (error) throw new Error(error.message);
  return Number(count) || 0;
}

/**
 * @param {import('@supabase/supabase-js').SupabaseClient} supabase
 * @param {{ force?: boolean, now?: number }} [opts]
 * @returns {Promise<{ references: number, images: number }>}
 */
async function fetchCatalogStats(supabase, opts = {}) {
  const now = opts.now ?? Date.now();
  if (!opts.force && cache.stats && now - cache.at < CATALOG_STATS_TTL_MS) {
    return cache.stats;
  }

  const [references, images] = await Promise.all([
    countRows(supabase.from(CATALOG_VIEW).select('id', { count: 'exact', head: true })),
    countRows(
      supabase
        .from(CATALOG_VIEW)
        .select('id', { count: 'exact', head: true })
        .not('image_url', 'is', null)
        .neq('image_url', ''),
    ),
  ]);

  const stats = {
    references: floorToHundred(references),
    images: floorToHundred(images),
  };
  cache = { at: now, stats };
  return stats;
}

function clearCatalogStatsCache() {
  cache = { at: 0, stats: null };
}

module.exports = {
  fetchCatalogStats,
  clearCatalogStatsCache,
  floorToHundred,
  CATALOG_STATS_TTL_MS,
};
