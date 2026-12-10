'use strict';

const { createTtlCache } = require('./ttlCache');

const USER_UNREAD_TTL_MS = 3 * 60 * 1000;
const PUBLISHED_TTL_MS = 5 * 60 * 1000;
const WATCH_FLAG_TTL_MS = 60 * 60 * 1000;

const userUnreadCache = createTtlCache({ ttlMs: USER_UNREAD_TTL_MS, maxEntries: 2000 });
const publishedCache = createTtlCache({ ttlMs: PUBLISHED_TTL_MS, maxEntries: 4 });
const watchFlagCache = createTtlCache({ ttlMs: WATCH_FLAG_TTL_MS, maxEntries: 2000 });

function unreadCacheKey(userId) {
  return `bell:${userId}`;
}

function invalidateBellUnread(userId) {
  if (userId) userUnreadCache.delete(unreadCacheKey(userId));
}

function countPublishedAfter(publishedAts, baselineMs, nowMs) {
  let count = 0;
  for (const iso of publishedAts || []) {
    const t = new Date(iso).getTime();
    if (!Number.isFinite(t)) continue;
    if (t > baselineMs && t <= nowMs) count += 1;
  }
  return count;
}

function unreadBaselineMs(readRow, userCreatedAt, nowMs) {
  const userCreatedMs = userCreatedAt ? new Date(userCreatedAt).getTime() : nowMs;
  const createdMs = Number.isFinite(userCreatedMs) ? userCreatedMs : nowMs;
  const floor90Ms = nowMs - 90 * 24 * 60 * 60 * 1000;
  if (readRow?.last_seen_at) {
    const seen = new Date(readRow.last_seen_at).getTime();
    if (Number.isFinite(seen)) return seen;
  }
  return Math.max(createdMs, floor90Ms);
}

async function loadPublishedAts(db, nowMs) {
  const cached = publishedCache.get('published', nowMs);
  if (cached) return cached;
  const nowIso = new Date(nowMs).toISOString();
  const { data, error } = await db
    .from('changelog_entries')
    .select('published_at')
    .not('published_at', 'is', null)
    .lte('published_at', nowIso);
  if (error) throw error;
  const publishedAts = (data || []).map((row) => row.published_at).filter(Boolean);
  publishedCache.set('published', publishedAts, nowMs);
  return publishedAts;
}

async function userHasPriceWatches(db, userId, nowMs) {
  const key = `watches:${userId}`;
  const cached = watchFlagCache.get(key, nowMs);
  if (cached !== undefined) return cached;
  const { count, error } = await db
    .from('catalog_price_watches')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId);
  if (error) {
    // Tabla ausente o RLS: no bloqueamos el campanario de changelog.
    if (error.code === '42P01' || /catalog_price_watches/i.test(error.message || '')) {
      watchFlagCache.set(key, false, nowMs);
      return false;
    }
    throw error;
  }
  const has = (count ?? 0) > 0;
  watchFlagCache.set(key, has, nowMs);
  return has;
}

async function loadNoticeCount(db, userId) {
  const { count, error } = await db
    .from('catalog_price_watch_notices')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .is('read_at', null);
  if (error) {
    if (error.code === '42P01' || /catalog_price_watch_notices/i.test(error.message || '')) {
      return 0;
    }
    throw error;
  }
  return count ?? 0;
}

/**
 * Cuenta novedades + avisos de precio en una sola ronda, con caché corta por usuario.
 * @returns {Promise<{ count: number, changelog: number, notices: number }>}
 */
async function getBellUnreadCount({ db, userId, userCreatedAt, now = Date.now() }) {
  const key = unreadCacheKey(userId);
  const cached = userUnreadCache.get(key, now);
  if (cached) return cached;

  const { data: readRow, error: readErr } = await db
    .from('user_changelog_reads')
    .select('last_seen_at')
    .eq('user_id', userId)
    .maybeSingle();
  if (readErr) throw readErr;

  const publishedAts = await loadPublishedAts(db, now);
  const baselineMs = unreadBaselineMs(readRow, userCreatedAt, now);
  const changelog = countPublishedAfter(publishedAts, baselineMs, now);

  let notices = 0;
  const hasWatches = await userHasPriceWatches(db, userId, now);
  if (hasWatches) notices = await loadNoticeCount(db, userId);

  const result = { count: changelog + notices, changelog, notices };
  userUnreadCache.set(key, result, now);
  return result;
}

function resetBellUnreadCaches() {
  userUnreadCache.clear();
  publishedCache.clear();
  watchFlagCache.clear();
}

module.exports = {
  USER_UNREAD_TTL_MS,
  getBellUnreadCount,
  invalidateBellUnread,
  unreadBaselineMs,
  countPublishedAfter,
  resetBellUnreadCaches,
};
