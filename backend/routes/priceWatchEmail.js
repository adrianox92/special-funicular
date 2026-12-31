/**
 * POST /api/public/price-watch-email/unsubscribe  { token }
 * Baja del email de «Lo busco» desde el enlace del correo, sin iniciar sesión.
 * La campana sigue avisando. Es POST para que un antivirus que abra el enlace no dé de baja a nadie.
 */

const express = require('express');
const { getServiceClient } = require('../lib/supabaseClients');
const { decodeNoticeToken } = require('../lib/noticeToken');
const { EMAIL_PREF_KEY } = require('../lib/priceWatchMailer');

const router = express.Router();

router.post('/unsubscribe', async (req, res) => {
  const noticeId = decodeNoticeToken(req.body?.token);
  if (!noticeId) return res.status(400).json({ error: 'Enlace no válido' });
  const db = getServiceClient();
  if (!db) return res.status(503).json({ error: 'Servicio no configurado' });
  try {
    const { data: notice, error } = await db
      .from('catalog_price_watch_notices')
      .select('user_id')
      .eq('id', noticeId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!notice) return res.status(404).json({ error: 'Enlace no válido' });
    // Supabase mezcla user_metadata: el resto de claves no se toca.
    const { error: updateError } = await db.auth.admin.updateUserById(notice.user_id, {
      user_metadata: { [EMAIL_PREF_KEY]: false },
    });
    if (updateError) throw new Error(updateError.message);
    return res.json({ ok: true });
  } catch (err) {
    console.error('[price-watch-email] unsubscribe', err.message);
    return res.status(500).json({ error: 'No se pudo guardar el cambio' });
  }
});

module.exports = router;
