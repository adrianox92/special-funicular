/**
 * Resuelve el usuario de un access token JWT sin pegarle a /auth/v1/user en cada
 * request. Orden: caché ~60s → HS256 local (SUPABASE_JWT_SECRET) → getClaims (JWKS)
 * → getUser. No se acepta el JWT sin verificar.
 *
 * @param {import('@supabase/supabase-js').SupabaseClient} supabase
 * @param {string} token
 * @returns {Promise<{ user: object|null, error: object|null, source: 'cache'|'local'|'claims'|'getUser' }>}
 */

const crypto = require('crypto');
const { createTtlCache } = require('./ttlCache');
const { readJwtHeader, verifyHs256Jwt, jwtSecretFromEnv } = require('./verifyHs256Jwt');

const AUTH_CACHE_TTL_MS = 60 * 1000;
const tokenCache = createTtlCache({ ttlMs: AUTH_CACHE_TTL_MS, maxEntries: 4000 });

function userFromJwtClaims(claims) {
  if (!claims || typeof claims !== 'object' || !claims.sub) return null;
  const meta = claims.user_metadata && typeof claims.user_metadata === 'object' ? claims.user_metadata : {};
  const app = claims.app_metadata && typeof claims.app_metadata === 'object' ? claims.app_metadata : {};
  const email = claims.email || meta.email || null;
  return {
    id: claims.sub,
    email,
    role: claims.role || 'authenticated',
    aud: claims.aud,
    app_metadata: app,
    user_metadata: meta,
    created_at: claims.created_at || null,
    is_anonymous: claims.is_anonymous === true,
  };
}

function tokenCacheKey(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function cacheGet(token) {
  const hit = tokenCache.get(tokenCacheKey(token));
  if (!hit || !hit.user) return null;
  if (typeof hit.exp === 'number' && hit.exp * 1000 <= Date.now()) {
    tokenCache.delete(tokenCacheKey(token));
    return null;
  }
  return hit;
}

function cacheSet(token, user, source, exp) {
  if (!token || !user) return;
  tokenCache.set(tokenCacheKey(token), { user, source, exp });
}

function resetAuthUserCache() {
  tokenCache.clear();
}

async function resolveFromGetClaims(supabase, token) {
  if (!supabase?.auth || typeof supabase.auth.getClaims !== 'function') {
    return null;
  }
  try {
    const { data, error } = await supabase.auth.getClaims(token);
    const claims = data && (data.claims || data);
    if (!error && claims) {
      const user = userFromJwtClaims(claims);
      if (user) {
        return { user, error: null, source: 'claims', exp: claims.exp };
      }
    }
  } catch {
    // firma inválida / JWKS: caer a getUser
  }
  return null;
}

async function resolveAuthUser(supabase, token) {
  if (!token) {
    return { user: null, error: { message: 'missing token' }, source: 'getUser' };
  }

  const cached = cacheGet(token);
  if (cached) {
    return { user: cached.user, error: null, source: 'cache' };
  }

  const header = readJwtHeader(token);
  const secret = jwtSecretFromEnv();
  if (header?.alg === 'HS256' && secret) {
    const local = verifyHs256Jwt(token, secret);
    if (!local.error && local.claims) {
      const user = userFromJwtClaims(local.claims);
      if (user) {
        cacheSet(token, user, 'local', local.claims.exp);
        return { user, error: null, source: 'local' };
      }
    }
    if (local.error?.expired) {
      return { user: null, error: { message: 'Token inválido o expirado' }, source: 'local' };
    }
    // Secreto mal puesto o firma rara: no bloqueamos; caemos al flujo anterior.
  }

  const fromClaims = await resolveFromGetClaims(supabase, token);
  if (fromClaims) {
    cacheSet(token, fromClaims.user, 'claims', fromClaims.exp);
    return { user: fromClaims.user, error: null, source: 'claims' };
  }

  const { data, error } = await supabase.auth.getUser(token);
  const user = data?.user || null;
  if (user && !error) {
    const exp = typeof user.exp === 'number' ? user.exp : undefined;
    cacheSet(token, user, 'getUser', exp);
  }
  return { user, error: error || null, source: 'getUser' };
}

module.exports = {
  userFromJwtClaims,
  resolveAuthUser,
  resetAuthUserCache,
  AUTH_CACHE_TTL_MS,
};
