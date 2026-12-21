'use strict';

/**
 * Tokens de integración de solo escritura (p. ej. SmartRace Data Interface).
 * Se guardan hasheados (mismo SHA-256 que user_api_keys) y, si hay
 * API_KEY_ENCRYPT_SECRET, también cifrados para poder volver a mostrar la URL en Perfil.
 */

const crypto = require('crypto');
const { hashApiKey } = require('./apiKeyHash');
const { encryptApiKey, decryptApiKey } = require('./apiKeyEncrypt');

const TOKEN_PREFIX = 'sr_';
const TOKEN_BYTES = 24;
const LAST_USED_THROTTLE_MS = 60 * 1000;

function generateIntegrationToken() {
  return `${TOKEN_PREFIX}${crypto.randomBytes(TOKEN_BYTES).toString('base64url')}`;
}

function looksLikeIntegrationToken(token) {
  return typeof token === 'string' && /^sr_[A-Za-z0-9_-]{20,64}$/.test(token);
}

function tryEncrypt(plain) {
  try {
    return encryptApiKey(plain);
  } catch {
    return null;
  }
}

function tryDecrypt(enc) {
  if (!enc) return null;
  try {
    return decryptApiKey(enc);
  } catch {
    return null;
  }
}

/**
 * @param {import('@supabase/supabase-js').SupabaseClient} supabase
 * @param {string} userId
 * @param {string} source
 */
async function getActiveIntegrationToken(supabase, userId, source) {
  const { data, error } = await supabase
    .from('integration_tokens')
    .select('id, user_id, source, key_prefix, token_enc, created_at, last_used_at, revoked_at, last_track_name')
    .eq('user_id', userId)
    .eq('source', source)
    .is('revoked_at', null)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) return { error, row: null };
  return { error: null, row: data || null };
}

/**
 * Revoca el token activo (si lo hay) y crea uno nuevo. Sirve para "Conectar" y "Rotar".
 * @param {import('@supabase/supabase-js').SupabaseClient} supabase
 * @param {string} userId
 * @param {string} source
 */
async function issueIntegrationToken(supabase, userId, source) {
  const previous = await getActiveIntegrationToken(supabase, userId, source);
  if (previous.error) return { error: previous.error };

  if (previous.row) {
    const { error: revokeErr } = await supabase
      .from('integration_tokens')
      .update({ revoked_at: new Date().toISOString() })
      .eq('id', previous.row.id);
    if (revokeErr) return { error: revokeErr };
  }

  const plain = generateIntegrationToken();
  const row = {
    user_id: userId,
    source,
    token_hash: hashApiKey(plain),
    token_enc: tryEncrypt(plain),
    key_prefix: plain.slice(0, 8),
    last_track_name: previous.row ? previous.row.last_track_name || null : null,
  };
  const { data, error } = await supabase
    .from('integration_tokens')
    .insert([row])
    .select('id, key_prefix, created_at, last_used_at')
    .single();
  if (error) return { error };
  return { error: null, token: plain, row: data, rotated: Boolean(previous.row) };
}

/**
 * @param {import('@supabase/supabase-js').SupabaseClient} supabase
 * @param {string} userId
 * @param {string} source
 */
async function revokeIntegrationToken(supabase, userId, source) {
  const { data, error } = await supabase
    .from('integration_tokens')
    .update({ revoked_at: new Date().toISOString() })
    .eq('user_id', userId)
    .eq('source', source)
    .is('revoked_at', null)
    .select('id');
  if (error) return { error };
  return { error: null, revoked: (data || []).length };
}

/**
 * Busca el token por hash. Devuelve null si no existe, está revocado o es de otra fuente.
 * @param {import('@supabase/supabase-js').SupabaseClient} supabase
 * @param {string} plain
 * @param {string} source
 */
async function resolveIntegrationToken(supabase, plain, source) {
  if (!looksLikeIntegrationToken(plain)) return { error: null, row: null };
  const { data, error } = await supabase
    .from('integration_tokens')
    .select('id, user_id, source, revoked_at, last_used_at, last_track_name')
    .eq('token_hash', hashApiKey(plain))
    .maybeSingle();
  if (error) return { error, row: null };
  if (!data || data.revoked_at || data.source !== source) return { error: null, row: null };
  return { error: null, row: data };
}

/**
 * Actualiza last_used_at como mucho una vez por minuto (evita una escritura por vuelta).
 * @param {import('@supabase/supabase-js').SupabaseClient} supabase
 * @param {{ id: string, last_used_at?: string|null }} row
 */
async function touchIntegrationToken(supabase, row, nowMs = Date.now()) {
  const last = row.last_used_at ? new Date(row.last_used_at).getTime() : 0;
  if (Number.isFinite(last) && nowMs - last < LAST_USED_THROTTLE_MS) return;
  await supabase
    .from('integration_tokens')
    .update({ last_used_at: new Date(nowMs).toISOString() })
    .eq('id', row.id);
}

module.exports = {
  TOKEN_PREFIX,
  generateIntegrationToken,
  looksLikeIntegrationToken,
  getActiveIntegrationToken,
  issueIntegrationToken,
  revokeIntegrationToken,
  resolveIntegrationToken,
  touchIntegrationToken,
  tryDecrypt,
};
