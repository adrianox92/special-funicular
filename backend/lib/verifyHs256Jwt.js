'use strict';

const crypto = require('crypto');

function b64urlToBuffer(value) {
  const str = String(value || '').replace(/-/g, '+').replace(/_/g, '/');
  const pad = '='.repeat((4 - (str.length % 4)) % 4);
  return Buffer.from(str + pad, 'base64');
}

function parseJsonPart(part) {
  try {
    return JSON.parse(b64urlToBuffer(part).toString('utf8'));
  } catch {
    return null;
  }
}

function readJwtHeader(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return null;
  const header = parseJsonPart(parts[0]);
  return header && typeof header === 'object' ? header : null;
}

/**
 * Verifica un JWT HS256 con el secreto del proyecto. No acepta alg=none ni otros alg.
 * @returns {{ claims: object, error: null } | { claims: null, error: { message: string, expired?: boolean } }}
 */
function verifyHs256Jwt(token, secret) {
  if (!secret) {
    return { claims: null, error: { message: 'missing jwt secret' } };
  }
  const parts = String(token || '').split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    return { claims: null, error: { message: 'malformed jwt' } };
  }
  const header = parseJsonPart(parts[0]);
  if (!header || header.alg !== 'HS256') {
    return { claims: null, error: { message: 'unsupported alg' } };
  }
  const expected = crypto.createHmac('sha256', secret).update(`${parts[0]}.${parts[1]}`).digest();
  const actual = b64urlToBuffer(parts[2]);
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    return { claims: null, error: { message: 'invalid signature' } };
  }
  const claims = parseJsonPart(parts[1]);
  if (!claims || typeof claims !== 'object') {
    return { claims: null, error: { message: 'malformed jwt' } };
  }
  const now = Math.floor(Date.now() / 1000);
  if (typeof claims.nbf === 'number' && claims.nbf > now) {
    return { claims: null, error: { message: 'not yet valid' } };
  }
  if (typeof claims.exp === 'number' && claims.exp <= now) {
    return { claims: null, error: { message: 'expired', expired: true } };
  }
  return { claims, error: null };
}

function jwtSecretFromEnv(env = process.env) {
  const raw = env.SUPABASE_JWT_SECRET || env.JWT_SECRET;
  return typeof raw === 'string' && raw.trim() ? raw.trim() : '';
}

module.exports = {
  readJwtHeader,
  verifyHs256Jwt,
  jwtSecretFromEnv,
};
