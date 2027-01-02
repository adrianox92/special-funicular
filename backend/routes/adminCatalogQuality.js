/**
 * Avisos de fichas del catálogo que parecen estar mal (solo LICENSE_ADMIN_EMAILS).
 */
const express = require('express');
const adminRoute = require('../lib/adminRoute');
const { isUuid } = require('../lib/catalogSpecCoverage');
const {
  clearIssue,
  dismissIssue,
  listIssues,
  previewPhotos,
  qualityStatus,
  startPhotoCheck,
  stopPhotoCheck,
} = require('../lib/catalogQuality');
const { mergeDuplicate, mergeOptions } = require('../lib/catalogMerge');
const { clearPublicCatalogCache } = require('./publicCatalog');

const router = express.Router();

router.get('/catalog-quality', adminRoute(async (admin, req, res) => {
  res.json(await qualityStatus(admin));
}));

router.get('/catalog-quality/issues', adminRoute(async (admin, req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  res.json(await listIssues(admin, { kind: req.query.kind, page }));
}));

router.post('/catalog-quality/photos/preview', adminRoute(async (admin, req, res) => {
  res.json({ items: await previewPhotos(admin) });
}));

router.post('/catalog-quality/photos/run', adminRoute(async (admin, req, res) => {
  const { started } = await startPhotoCheck(admin);
  res.status(202).json({ started });
}));

router.post('/catalog-quality/photos/stop', adminRoute(async (admin, req, res) => {
  stopPhotoCheck();
  res.json({ ok: true });
}));

const onIssue = (action) => adminRoute(async (admin, req, res) => {
  if (!isUuid(req.params.id)) return res.status(400).json({ error: 'id no es un UUID.' });
  return res.json((await action(admin, req.params.id, req)) ?? { ok: true });
});
router.post('/catalog-quality/issues/:id/dismiss', onIssue(dismissIssue));
router.delete('/catalog-quality/issues/:id', onIssue(clearIssue));
router.get('/catalog-quality/issues/:id/merge', onIssue(mergeOptions));
router.post('/catalog-quality/issues/:id/merge', onIssue(async (admin, id, req) => {
  const result = await mergeDuplicate(admin, id, {
    keep: req.body?.keep, take: req.body?.take, userId: req.user?.id,
  });
  clearPublicCatalogCache();
  return result;
}));

module.exports = router;
