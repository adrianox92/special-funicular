/**
 * Coches de las tiendas que no están en el catálogo (solo LICENSE_ADMIN_EMAILS).
 */
const express = require('express');
const adminRoute = require('../lib/adminRoute');
const { isUuid } = require('../lib/catalogSpecCoverage');
const {
  createFromNews,
  dismissNews,
  linkToSimilar,
  listCatalogNews,
  markCreated,
  restoreNews,
} = require('../lib/catalogNews');

const router = express.Router();
const MAX_IDS = 100;

/** Ruta que actúa sobre los `ids` del cuerpo. */
const withIds = (handler) => adminRoute(async (admin, req, res) => {
  const ids = Array.isArray(req.body?.ids) ? [...new Set(req.body.ids)] : [];
  if (!ids.length || ids.length > MAX_IDS || !ids.every(isUuid)) {
    return res.status(400).json({ error: `ids debe tener entre 1 y ${MAX_IDS} UUID.` });
  }
  return res.json({ ok: true, ...(await handler(admin, ids)) });
});

router.get('/catalog-news', adminRoute(async (admin, req, res) => {
  const { type, q } = req.query;
  const brandId = req.query.brand_id || null;
  if (brandId && brandId !== 'none' && !isUuid(brandId)) {
    return res.status(400).json({ error: 'brand_id no es un UUID.' });
  }
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  return res.json(await listCatalogNews(admin, { type, brandId, q, page }));
}));

router.post('/catalog-news/create', withIds(createFromNews));
router.post('/catalog-news/dismiss', withIds(dismissNews));
router.post('/catalog-news/restore', withIds(restoreNews));

router.post('/catalog-news/:id/created', adminRoute(async (admin, req, res) => {
  const itemId = req.body?.catalog_item_id;
  if (!isUuid(req.params.id) || !isUuid(itemId)) return res.status(400).json({ error: 'id no es un UUID.' });
  await markCreated(admin, req.params.id, itemId);
  return res.json({ ok: true });
}));

router.post('/catalog-news/:id/link', adminRoute(async (admin, req, res) => {
  if (!isUuid(req.params.id)) return res.status(400).json({ error: 'id no es un UUID.' });
  await linkToSimilar(admin, req.params.id);
  return res.json({ ok: true });
}));

module.exports = router;
