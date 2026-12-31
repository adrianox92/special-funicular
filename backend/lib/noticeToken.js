'use strict';

/**
 * Código de un aviso de «Lo busco» para los enlaces del email. Es el id aleatorio del
 * aviso en 22 caracteres: identifica al usuario en el servidor sin mostrar quién es.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function encodeNoticeToken(noticeId) {
  if (!UUID_RE.test(String(noticeId || ''))) return null;
  return Buffer.from(noticeId.replace(/-/g, ''), 'hex').toString('base64url');
}

/** @returns {string|null} id del aviso, o null si el código no tiene la forma esperada */
function decodeNoticeToken(token) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{22}$/.test(token)) return null;
  const hex = Buffer.from(token, 'base64url').toString('hex');
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

module.exports = { encodeNoticeToken, decodeNoticeToken };
