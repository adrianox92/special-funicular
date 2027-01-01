const express = require('express');
const cronAuth = require('../middleware/cronAuth');
const authMiddleware = require('../middleware/auth');
const { runWeeklyDigest, buildWeeklyDigestForUser } = require('../lib/weeklyDigest');
const { runCatalogGapReport } = require('../lib/catalogGapReport');
const { getAdapter } = require('../lib/shopAdapters');
const { runShopOfferBatch, runShopOfferLookup, createSupabaseShopOfferIo } = require('../lib/shopOfferSync');
const { sendShopOfferReport, publicShopOfferResult } = require('../lib/shopOfferReport');
const { syncSpareParts } = require('../lib/sparePartsSync');
const { runDailyColorFill } = require('../lib/catalogColorFill');
const { createShortCode } = require('../lib/shortCode');
const { sendPriceWatchEmails } = require('../lib/priceWatchMailer');
const { getServiceClient } = require('../lib/supabaseClients');
const { captureCatalogSpecCoverage } = require('../lib/catalogSpecCoverage');
const { sendWeeklyDigestNotification } = require('../lib/notifier');

const router = express.Router();

/**
 * POST /api/cron/weekly-digest
 * Header: Authorization: Bearer ${CRON_SECRET}
 * Query: force=1 (procesar todos los usuarios con digest activo, ignorar día)
 */
router.post('/weekly-digest', cronAuth, async (req, res) => {
  try {
    const force = req.query.force === '1' || req.query.force === 'true';
    const results = await runWeeklyDigest({ force });
    res.json({ ok: true, ...results });
  } catch (e) {
    console.error('[cron] weekly-digest:', e);
    res.status(500).json({ error: e.message || 'Error al enviar digest' });
  }
});

/**
 * POST /api/cron/weekly-digest/test
 * JWT — envía digest de prueba solo al usuario actual.
 */
router.post('/weekly-digest/test', authMiddleware, async (req, res) => {
  try {
    const admin = getServiceClient();
    if (!admin) return res.status(503).json({ error: 'Service role no disponible' });
    const digest = await buildWeeklyDigestForUser(admin, req.user.id);
    await sendWeeklyDigestNotification(req.user.id, digest);
    res.json({ ok: true, message: 'Resumen semanal de prueba enviado.' });
  } catch (e) {
    if (e.code === 'NO_CHANNELS') {
      return res.status(400).json({ error: e.message });
    }
    console.error('[cron] weekly-digest/test:', e);
    res.status(500).json({ error: e.message || 'Error al enviar digest de prueba' });
  }
});

/**
 * POST /api/cron/catalog-gap-report
 * Header: Authorization: Bearer ${CRON_SECRET}
 * Query: force=1 (enviar aunque no sean las 9:00 Europe/Madrid de un lunes o jueves)
 *
 * Render Cron: `0 7,8 * * 1,4` (UTC: 07:00 y 08:00, lunes y jueves).
 * El job solo envía cuando en Madrid son las 9:00 de un lunes o jueves.
 */
router.post('/catalog-gap-report', cronAuth, async (req, res) => {
  try {
    const force = req.query.force === '1' || req.query.force === 'true';
    const result = await runCatalogGapReport({ force });
    res.json({ ok: true, ...result });
  } catch (e) {
    console.error('[cron] catalog-gap-report:', e);
    res.status(500).json({ error: e.message || 'Error al enviar informe de catálogo' });
  }
});

/**
 * POST /api/cron/shop-offers
 * Header: Authorization: Bearer ${CRON_SECRET}
 *
 * Render Cron diario `0 6 * * *` (06:00 UTC). Las tiendas con listado se
 * sincronizan enteras. Las demás recomprueban sus ofertas y buscan las
 * referencias que ya están en stock en otra tienda, con un tope de tiempo.
 * Slotmania se omite si Chrome no está instalado (runtime nativo de Render);
 * la tienda sigue activa y un cron externo con Chrome actualiza sus ofertas.
 *
 * Al acabar se rellena el color de las fichas nuevas con foto (ver catalogColorFill.js).
 *
 * El lote responde 202 enseguida. El proxy de Render corta a los 100 segundos
 * y, con varias tiendas, el trabajo pasa de ese límite. El resumen llega por correo.
 */
let shopOfferBatchRunning = false;

router.post('/shop-offers', cronAuth, async (req, res) => {
  const admin = getServiceClient();
  let startedHere = false;
  try {
    if (!admin) return res.status(503).json({ error: 'Service role no disponible' });
    const reference = String(req.query.reference || '').trim();
    if (reference) {
      const result = await runShopOfferLookup({
        io: createSupabaseShopOfferIo(admin, { createShortCode }),
        getAdapter,
        reference,
        pauseMs: 200,
        newShortCode: createShortCode,
      });
      if (!result.found) {
        return res.status(404).json({ error: 'La referencia no está en el catálogo', reference });
      }
      return res.json({ ok: true, ...result });
    }
    if (shopOfferBatchRunning) {
      return res.status(202).json({ ok: true, started: false, reason: 'already_running' });
    }
    startedHere = true;
    shopOfferBatchRunning = true;
    res.status(202).json({ ok: true, started: true });
  } catch (e) {
    if (startedHere) shopOfferBatchRunning = false;
    console.error('[cron] shop-offers:', e);
    if (!res.headersSent) {
      res.status(500).json({ error: e.message || 'Error al revisar ofertas de tienda' });
    }
    return;
  }

  const now = new Date();
  try {
    const result = await runShopOfferBatch({
      io: createSupabaseShopOfferIo(admin, { createShortCode }),
      getAdapter,
      now,
      newShortCode: createShortCode,
      pauseMs: 200,
    });
    const email = await sendShopOfferReport({ summary: result, now });
    console.log('[cron] shop-offers done', {
      seconds: Math.round((Date.now() - now.getTime()) / 1000),
      ...publicShopOfferResult(result, email),
    });
  } catch (e) {
    console.error('[cron] shop-offers:', e);
  } finally {
    shopOfferBatchRunning = false;
  }
  // Con las ofertas ya guardadas y el informe enviado: si algo falla, no les afecta.
  await emailPriceWatches(admin);
  await refreshSpareParts(admin);
  await fillCatalogColors(admin);
});

async function fillCatalogColors(admin) {
  try {
    console.log('[cron] catalog-colors done', await runDailyColorFill(admin));
  } catch (e) {
    console.error('[cron] catalog-colors:', e);
  }
}

async function emailPriceWatches(admin) {
  try {
    console.log('[cron] price-watch-emails done', await sendPriceWatchEmails(admin));
  } catch (e) {
    console.error('[cron] price-watch-emails:', e);
  }
}

let sparePartsRunning = false;

async function refreshSpareParts(admin, options = {}) {
  if (sparePartsRunning) return;
  sparePartsRunning = true;
  const startedAt = Date.now();
  try {
    const result = await syncSpareParts({ admin, ...options });
    console.log('[cron] spare-parts done', {
      seconds: Math.round((Date.now() - startedAt) / 1000),
      ...result,
    });
  } catch (e) {
    console.error('[cron] spare-parts:', e);
  } finally {
    sparePartsRunning = false;
  }
}

/**
 * POST /api/cron/spare-parts
 * Header: Authorization: Bearer ${CRON_SECRET}
 *
 * Llena ya el catálogo de recambios, sin esperar a la semana. No hace falta programarla:
 * el cron de shop-offers lo refresca cuando toca. Responde 202 y el resumen va al log.
 */
router.post('/spare-parts', cronAuth, async (req, res) => {
  const admin = getServiceClient();
  if (!admin) return res.status(503).json({ error: 'Service role no disponible' });
  if (sparePartsRunning) {
    return res.status(202).json({ ok: true, started: false, reason: 'already_running' });
  }
  res.status(202).json({ ok: true, started: true });
  await refreshSpareParts(admin, { force: true });
});

/**
 * POST /api/cron/catalog-spec-snapshot
 * Header: Authorization: Bearer ${CRON_SECRET}
 *
 * Render Cron diario `0 5 * * *` (05:00 UTC). Sustituye el snapshot del día
 * en Europe/Madrid. Repetir la llamada no duplica filas.
 */
router.post('/catalog-spec-snapshot', cronAuth, async (req, res) => {
  try {
    const admin = getServiceClient();
    if (!admin) return res.status(503).json({ error: 'Service role no disponible' });
    const result = await captureCatalogSpecCoverage(admin);
    res.json(result);
  } catch (e) {
    console.error('[cron] catalog-spec-snapshot:', e);
    res.status(e.status || 500).json({ error: e.message || 'Error al capturar la cobertura' });
  }
});

module.exports = router;
