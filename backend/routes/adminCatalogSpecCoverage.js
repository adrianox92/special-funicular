/**
 * Cobertura de especificaciones técnicas del catálogo (solo LICENSE_ADMIN_EMAILS).
 */
const express = require('express');
const { getServiceClient } = require('../lib/supabaseClients');
const { assertLicenseAdmin } = require('../lib/licenseAdminAuth');
const {
  parsePeriod,
  parseMinCards,
  parseDays,
  parseDir,
  isUuid,
  knownSeriesField,
  loadSummary,
  loadBrands,
  loadFields,
  loadSeries,
  captureCatalogSpecCoverage,
  DEFAULT_MIN_CARDS,
} = require('../lib/catalogSpecCoverage');
const {
  CATALOG_SPEC_COVERAGE_FIELDS,
  CATALOG_SPEC_COVERAGE_EXCLUDED,
  coverageKeyFieldKeys,
} = require('../lib/catalogSpecCoverageFields');

const router = express.Router();

const SERVICE_ROLE_ERROR = 'Servicio no disponible: falta SUPABASE_SERVICE_ROLE_KEY en el servidor.';

function requireAdminClient(req, res) {
  if (!assertLicenseAdmin(req, res)) return null;
  const admin = getServiceClient();
  if (!admin) {
    res.status(503).json({ error: SERVICE_ROLE_ERROR });
    return null;
  }
  return admin;
}

router.get('/catalog-spec-coverage/config', (req, res) => {
  if (!assertLicenseAdmin(req, res)) return;
  res.json({
    fields: CATALOG_SPEC_COVERAGE_FIELDS,
    excluded: CATALOG_SPEC_COVERAGE_EXCLUDED,
    keyFields: coverageKeyFieldKeys(),
    defaultMinCards: DEFAULT_MIN_CARDS,
  });
});

router.get('/catalog-spec-coverage/summary', async (req, res) => {
  const admin = requireAdminClient(req, res);
  if (!admin) return;
  const period = parsePeriod(req.query.period ?? 30);
  if (!period) {
    return res.status(400).json({ error: 'El periodo debe ser 7, 30 o 90.' });
  }
  try {
    const payload = await loadSummary(admin, period, new Date());
    res.json(payload);
  } catch (error) {
    console.error('[catalog-spec-coverage] summary:', error);
    res.status(500).json({ error: error.message || 'Error al leer la cobertura' });
  }
});

router.get('/catalog-spec-coverage/brands', async (req, res) => {
  const admin = requireAdminClient(req, res);
  if (!admin) return;
  const period = parsePeriod(req.query.period ?? 30);
  if (!period) {
    return res.status(400).json({ error: 'El periodo debe ser 7, 30 o 90.' });
  }
  const minCards = parseMinCards(req.query.minCards);
  if (minCards == null) {
    return res.status(400).json({ error: 'minCards debe ser un entero mayor o igual que 0.' });
  }
  try {
    const payload = await loadBrands(admin, {
      period,
      minCards,
      sort: req.query.sort || 'coverage',
      dir: parseDir(req.query.dir),
    });
    res.json(payload);
  } catch (error) {
    console.error('[catalog-spec-coverage] brands:', error);
    res.status(500).json({ error: error.message || 'Error al leer la cobertura por marca' });
  }
});

router.get('/catalog-spec-coverage/fields', async (req, res) => {
  const admin = requireAdminClient(req, res);
  if (!admin) return;
  const period = parsePeriod(req.query.period ?? 30);
  if (!period) {
    return res.status(400).json({ error: 'El periodo debe ser 7, 30 o 90.' });
  }
  const brandId = req.query.brandId ? String(req.query.brandId).trim() : null;
  if (brandId && !isUuid(brandId)) {
    return res.status(400).json({ error: 'brandId no es un UUID.' });
  }
  try {
    const payload = await loadFields(admin, {
      period,
      brandId,
      sort: req.query.sort || 'coverage',
      dir: parseDir(req.query.dir),
    });
    res.json(payload);
  } catch (error) {
    console.error('[catalog-spec-coverage] fields:', error);
    res.status(500).json({ error: error.message || 'Error al leer la cobertura por campo' });
  }
});

router.get('/catalog-spec-coverage/series', async (req, res) => {
  const admin = requireAdminClient(req, res);
  if (!admin) return;
  const field = String(req.query.field || '').trim();
  if (!knownSeriesField(field)) {
    return res.status(400).json({ error: 'Campo no incluido en la cobertura.' });
  }
  const brandId = req.query.brandId ? String(req.query.brandId).trim() : null;
  if (brandId && !isUuid(brandId)) {
    return res.status(400).json({ error: 'brandId no es un UUID.' });
  }
  const days = parseDays(req.query.days);
  if (days == null) {
    return res.status(400).json({ error: 'days debe ser un entero entre 1 y 400.' });
  }
  try {
    const payload = await loadSeries(admin, { field, brandId, days });
    res.json(payload);
  } catch (error) {
    console.error('[catalog-spec-coverage] series:', error);
    res.status(500).json({ error: error.message || 'Error al leer la serie' });
  }
});

router.post('/catalog-spec-coverage/snapshot', async (req, res) => {
  const admin = requireAdminClient(req, res);
  if (!admin) return;
  try {
    const result = await captureCatalogSpecCoverage(admin);
    res.json(result);
  } catch (error) {
    console.error('[catalog-spec-coverage] snapshot:', error);
    res.status(error.status || 500).json({ error: error.message || 'Error al capturar la cobertura' });
  }
});

module.exports = router;
