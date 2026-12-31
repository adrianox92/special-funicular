/**
 * GET /api/go/:code
 * Acortador en el dominio del sitio (rewrite de Vercel /go/:code).
 * Registra el clic y responde 302 a la ficha de la tienda.
 * Sin stock, manda a la ficha del catálogo y no cuenta el clic.
 */

const crypto = require('crypto');
const express = require('express');
const { getAnonClient, getServiceClient } = require('../lib/supabaseClients');
const { resolveGoTarget } = require('../lib/goTarget');
const { resolveAuthUser } = require('../lib/resolveAuthUser');
const { decodeNoticeToken } = require('../lib/noticeToken');

const router = express.Router();

function frontendBase() {
  return (process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/$/, '');
}

/** Cookie de un clic: la web la escribe al pulsar «Ver en tienda» y caduca en segundos. */
const CLICK_COOKIE = 'sdb_click';

function readCookie(header, name) {
  for (const part of String(header || '').split(';')) {
    const eq = part.indexOf('=');
    if (eq !== -1 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return '';
}

/**
 * Usuario que ha pulsado, o null. Un enlace normal no lleva Authorization,
 * así que la web pasa el token de la sesión en CLICK_COOKIE.
 */
async function clickUserId(headers) {
  const bearer = String(headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  const token = bearer || readCookie(headers.cookie, CLICK_COOKIE);
  if (!token) return null;
  try {
    const { user, error } = await resolveAuthUser(getAnonClient(), token);
    if (error || !user) return null;
    return user.id;
  } catch {
    return null;
  }
}

/** Usuario de un enlace del email de «Lo busco» (?u=), si el aviso es de esta misma oferta. */
async function noticeUserId(db, offerId, token) {
  const noticeId = decodeNoticeToken(token);
  if (!noticeId) return null;
  const { data, error } = await db
    .from('catalog_price_watch_notices')
    .select('user_id')
    .eq('id', noticeId)
    .eq('offer_id', offerId)
    .maybeSingle();
  if (error) {
    console.warn('[go] notice lookup error:', error.message);
    return null;
  }
  return data?.user_id || null;
}

async function recordClick(db, offerId, req) {
  const rawIp = req.headers['x-forwarded-for']?.split(',')[0]?.trim()
    || req.socket?.remoteAddress
    || '';
  const salt = process.env.IP_HASH_SALT || 'slotdb-salt';
  const ipHash = rawIp
    ? crypto.createHash('sha256').update(rawIp + salt).digest('hex')
    : null;
  const { error } = await db.from('catalog_shop_offer_clicks').insert([{
    offer_id: offerId,
    user_id: await clickUserId(req.headers) || await noticeUserId(db, offerId, req.query.u),
    referer: req.headers.referer ? String(req.headers.referer).slice(0, 512) : null,
    user_agent: req.headers['user-agent'] ? String(req.headers['user-agent']).slice(0, 512) : null,
    ip_hash: ipHash,
  }]);
  if (error) throw new Error(error.message);
}

router.get('/:code', async (req, res) => {
  const base = frontendBase();
  // Cada clic tiene que llegar aquí: ni el navegador ni la CDN pueden guardar el salto.
  res.set('Cache-Control', 'private, no-store');
  const code = String(req.params.code || '');
  if (!/^[A-Za-z0-9]{7}$/.test(code)) {
    return res.redirect(302, `${base}/catalogo`);
  }

  const db = getServiceClient();
  if (!db) return res.redirect(302, `${base}/catalogo`);

  try {
    const { data: offer, error } = await db
      .from('catalog_shop_offers')
      .select('id, catalog_item_id, product_url, in_stock, last_checked_at, catalog_shops(id, active)')
      .eq('short_code', code)
      .maybeSingle();
    if (error) throw new Error(error.message);

    const shop = Array.isArray(offer?.catalog_shops)
      ? offer.catalog_shops[0]
      : offer?.catalog_shops;
    const target = resolveGoTarget({ offer, shop, frontendBase: base });

    // HEAD lo usan los filtros de correo para revisar enlaces: no es un clic.
    if (target.recordClick && offer && req.method === 'GET') {
      // Sin await: identificar al usuario no debe retrasar el salto a la tienda.
      recordClick(db, offer.id, req).catch((clickError) => {
        console.warn('[go] click insert error:', clickError.message);
      });
    }

    return res.redirect(302, target.redirect);
  } catch (err) {
    console.error('[go] error:', err.message);
    return res.redirect(302, `${base}/catalogo`);
  }
});

module.exports = router;
