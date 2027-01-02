/**
 * Color de las fichas del catálogo a partir de su foto (solo LICENSE_ADMIN_EMAILS).
 */
const express = require('express');
const adminRoute = require('../lib/adminRoute');
const { isUuid } = require('../lib/catalogSpecCoverage');
const {
  colorFillStatus,
  listColorResults,
  previewColors,
  startColorFill,
  stopColorFill,
  undoColor,
} = require('../lib/catalogColorFill');

const router = express.Router();

router.get('/catalog-colors', adminRoute(async (admin, req, res) => {
  res.json(await colorFillStatus(admin));
}));

router.get('/catalog-colors/results', adminRoute(async (admin, req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  res.json(await listColorResults(admin, { filled: req.query.type !== 'unclear', page }));
}));

router.post('/catalog-colors/preview', adminRoute(async (admin, req, res) => {
  res.json({ items: await previewColors(admin) });
}));

router.post('/catalog-colors/run', adminRoute(async (admin, req, res) => {
  const { started } = await startColorFill(admin);
  res.status(202).json({ started });
}));

router.post('/catalog-colors/stop', adminRoute(async (admin, req, res) => {
  stopColorFill();
  res.json({ ok: true });
}));

router.post('/catalog-colors/:id/undo', adminRoute(async (admin, req, res) => {
  if (!isUuid(req.params.id)) return res.status(400).json({ error: 'id no es un UUID.' });
  await undoColor(admin, req.params.id);
  return res.json({ ok: true });
}));

module.exports = router;
