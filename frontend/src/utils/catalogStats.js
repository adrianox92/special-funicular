import api from '../lib/axios';

/**
 * Totales del catálogo para los contadores del homepage.
 * El backend ya los devuelve redondeados hacia abajo a la centena.
 * Mientras cargan, o si la API falla, se muestran estos valores.
 */
export const FALLBACK_CATALOG_STATS = Object.freeze({ references: 9600, images: 7000 });

const CACHE_TTL_MS = 10 * 60 * 1000;

let cache = { at: 0, stats: null };
let inflight = null;

function toCount(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function normalizeCatalogStats(raw) {
  return {
    references: toCount(raw?.references, FALLBACK_CATALOG_STATS.references),
    images: toCount(raw?.images, FALLBACK_CATALOG_STATS.images),
  };
}

/**
 * Formatea con separador de miles siempre (Intl en «es» no agrupa 4 cifras: «9600»).
 * @param {number} n
 * @param {string} locale código de la app (es, en, de, it)
 */
export function formatCatalogCount(n, locale) {
  const digits = String(Math.max(0, Math.floor(Number(n) || 0)));
  const sep = String(locale || '').toLowerCase().startsWith('en') ? ',' : '.';
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
}

/** Variables de interpolación para los textos del namespace «landing». */
export function catalogStatsI18nVars(stats, locale) {
  const s = normalizeCatalogStats(stats);
  return {
    refs: formatCatalogCount(s.references, locale),
    images: formatCatalogCount(s.images, locale),
  };
}

export function loadCatalogStats() {
  const now = Date.now();
  if (cache.stats && now - cache.at < CACHE_TTL_MS) return Promise.resolve(cache.stats);
  if (inflight) return inflight;
  inflight = api
    .get('/public/catalog/stats')
    .then((res) => {
      const stats = normalizeCatalogStats(res.data);
      cache = { at: Date.now(), stats };
      return stats;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}
