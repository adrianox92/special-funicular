const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const { hashApiKey } = require('../lib/apiKeyHash');

// Nota de memoria: el store in-memory de express-rate-limit expira automáticamente las
// entradas al final de cada ventana (windowMs). Mantener ventanas ≤ 15 min para que el GC
// las libere en tiempo razonable. Para producción con alto tráfico de IPs únicas (bots,
// crawlers) valorar rate-limit-redis para que el store no crezca en el proceso Node.

/** Inscripciones públicas: límite por IP */
const publicSignupLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiadas solicitudes. Inténtalo más tarde.' },
});

/**
 * Catálogo público (GET facets/items/detail): lecturas frecuentes; no comparte cupo con signup/pilot.
 * Ventana de 1 min para que el store se limpie rápido y no acumule IPs de bots.
 * 120/min cubre navegación + Googlebot; el SSR interno no consume cupo si hay secreto.
 */
function isCatalogInternalRequest(req) {
  const secret = process.env.CATALOG_INTERNAL_SECRET;
  if (!secret || !String(secret).trim()) return false;
  const token = req.get ? req.get('x-catalog-internal') : req.headers && req.headers['x-catalog-internal'];
  return Boolean(token && String(token) === String(secret).trim());
}

const publicCatalogReadLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: false,
  skip: isCatalogInternalRequest,
  message: { error: 'Demasiadas solicitudes. Inténtalo más tarde.' },
});

/**
 * Auth para app de sincronización: límite suave (configurable al arranque).
 * AUTH_RATE_LIMIT_MAX=0 desactiva el límite.
 */
function getAuthMax() {
  const raw = process.env.AUTH_RATE_LIMIT_MAX;
  if (raw === '0') return 0;
  if (raw == null || raw === '') return 120;
  const n = parseInt(String(raw), 10);
  return Number.isFinite(n) && n >= 0 ? n : 120;
}

const authMax = getAuthMax();

const authSoftLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: authMax === 0 ? 10_000_000 : authMax,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiadas solicitudes de autenticación. Inténtalo más tarde.' },
  skip: () => authMax === 0,
});

/** Formulario de contacto público: límite estricto por IP */
const contactLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiados envíos desde esta dirección. Inténtalo más tarde.' },
});

/** Preguntas al asistente de ayuda: por usuario autenticado; IP con ipKeyGenerator (IPv6) */
const helpAskLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Has superado el límite de preguntas al asistente. Inténtalo más tarde.' },
  keyGenerator: (req) => {
    if (req.user?.id) return `user:${req.user.id}`;
    return ipKeyGenerator(req.ip);
  },
});

/** Búsqueda exacta por código de barras al dar de alta un coche. */
const barcodeLookupLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiadas búsquedas de códigos. Inténtalo más tarde.' },
  keyGenerator: (req) => {
    if (req.user?.id) return `user:${req.user.id}`;
    return ipKeyGenerator(req.ip);
  },
});

/** Sugerencias de catálogo y valoraciones: por usuario autenticado */
const catalogContributionsLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiadas solicitudes al catálogo. Inténtalo más tarde.' },
  keyGenerator: (req) => {
    if (req.user?.id) return `user:${req.user.id}`;
    return ipKeyGenerator(req.ip);
  },
});

/** Feed iCal de clubes (suscripción pública con token). */
const publicClubIcsFeedLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: false,
  message: { error: 'Demasiadas solicitudes. Inténtalo más tarde.' },
});

/** Modo árbitro por enlace compartible (token en URL). */
const publicRefereeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiadas solicitudes. Inténtalo más tarde.' },
});

/**
 * Partner Sync (`/api/sync/*`): per API key, high enough for a live race.
 * SYNC_RATE_LIMIT_MAX=0 disables. Default 600 req / 60s.
 */
function getSyncRateLimitMax() {
  const raw = process.env.SYNC_RATE_LIMIT_MAX;
  if (raw === '0') return 0;
  if (raw == null || raw === '') return 600;
  const n = parseInt(String(raw), 10);
  return Number.isFinite(n) && n >= 0 ? n : 600;
}

function syncRateLimitKey(req) {
  const apiKey = req.headers['x-api-key'];
  if (apiKey && typeof apiKey === 'string' && apiKey.trim()) {
    try {
      return `sync:${hashApiKey(apiKey)}`;
    } catch {
      // fall through to IP
    }
  }
  return `sync-ip:${ipKeyGenerator(req.ip)}`;
}

function createSyncApiKeyLimiter(overrides = {}) {
  const windowMs = overrides.windowMs || 60 * 1000;
  return rateLimit({
    windowMs,
    max: (req, res) => {
      const configured = overrides.max != null ? overrides.max : getSyncRateLimitMax();
      if (configured === 0) return 10_000_000;
      return configured;
    },
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Demasiadas solicitudes. Inténtalo más tarde.' },
    keyGenerator: (req) => syncRateLimitKey(req),
    skip: () => (overrides.max != null ? overrides.max === 0 : getSyncRateLimitMax() === 0),
    handler(req, res, _next, options) {
      const retryAfterSec = Math.max(1, Math.ceil((options.windowMs || windowMs) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({ error: 'Demasiadas solicitudes. Inténtalo más tarde.' });
    },
  });
}

const syncApiKeyLimiter = createSyncApiKeyLimiter();

/**
 * SmartRace Data Interface (`/api/sync/smartrace/:token`): por token de la URL.
 * Una carrera de 6 coches genera ~1 evento/s; 600/min deja margen. Usa el mismo SYNC_RATE_LIMIT_MAX.
 */
function smartraceRateLimitKey(req) {
  const token = String(req.path || '').split('/').filter(Boolean)[0];
  if (token) {
    try {
      return `smartrace:${hashApiKey(token)}`;
    } catch {
      // fall through to IP
    }
  }
  return `smartrace-ip:${ipKeyGenerator(req.ip)}`;
}

const smartraceIngestLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: () => {
    const configured = getSyncRateLimitMax();
    return configured === 0 ? 10_000_000 : configured;
  },
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => smartraceRateLimitKey(req),
  skip: () => getSyncRateLimitMax() === 0,
  message: { ok: false, error: 'Demasiadas solicitudes. Inténtalo más tarde.' },
});

/** MCP de lectura: 60 req/min por token (o por IP si aún no hay Bearer). */
function mcpRateLimitKey(req) {
  const header = req.headers.authorization || '';
  if (header.toLowerCase().startsWith('bearer ')) {
    const token = header.slice(7).trim();
    if (token) {
      try {
        return `mcp:${hashApiKey(token)}`;
      } catch {
        // fall through to IP
      }
    }
  }
  return `mcp-ip:${ipKeyGenerator(req.ip)}`;
}

const mcpReadLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiadas solicitudes. Inténtalo más tarde.' },
  keyGenerator: (req) => mcpRateLimitKey(req),
});

/** OAuth del conector y metadatos: por IP, por debajo del cupo de carrera. */
const mcpOauthLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiadas solicitudes. Inténtalo más tarde.' },
  keyGenerator: (req) => `oauth-ip:${ipKeyGenerator(req.ip)}`,
});

module.exports = {
  publicSignupLimiter,
  publicCatalogReadLimiter,
  publicClubIcsFeedLimiter,
  publicRefereeLimiter,
  authSoftLimiter,
  contactLimiter,
  helpAskLimiter,
  catalogContributionsLimiter,
  barcodeLookupLimiter,
  syncApiKeyLimiter,
  smartraceIngestLimiter,
  smartraceRateLimitKey,
  createSyncApiKeyLimiter,
  getSyncRateLimitMax,
  syncRateLimitKey,
  mcpReadLimiter,
  mcpOauthLimiter,
  isCatalogInternalRequest,
};
