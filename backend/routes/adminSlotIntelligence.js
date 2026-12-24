/**
 * Slot Database Intelligence (solo LICENSE_ADMIN_EMAILS): qué coches se coleccionan,
 * cuáles se buscan, cuánto se paga y dónde se compran. Todo se agrega en la base de datos.
 *
 *   GET /slot-intelligence/overview — resumen, marcas y tiendas del periodo
 *   GET /slot-intelligence/cars     — fichas, paginadas y con filtros
 *   GET /slot-intelligence/cars/:id — detalle de una ficha
 *
 * ready: false si falta la migración 20261224160000_slot_intelligence_market.sql.
 */
const express = require('express');
const { getServiceClient } = require('../lib/supabaseClients');
const { assertLicenseAdmin } = require('../lib/licenseAdminAuth');
const { parseRange } = require('../lib/adminDateRange');

const router = express.Router();

const PAGE_SIZE = 25;
const MAX_PAGE = 10000;
const MAX_SEARCH_LENGTH = 80;
const VIEWS = ['all', 'popular', 'wanted', 'wanted_no_shop', 'in_shops', 'no_shop'];
const SORTS = ['owners', 'new_owners', 'seekers', 'paid', 'cheaper', 'dearer'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function parseCarFilters(query) {
  const brand = String(query.brand_id || '').trim();
  if (brand && !UUID.test(brand)) return { error: 'brand_id no es un UUID válido.' };
  const view = String(query.view || 'all');
  if (!VIEWS.includes(view)) return { error: `view debe ser ${VIEWS.join(', ')}.` };
  const sort = String(query.sort || 'owners');
  if (!SORTS.includes(sort)) return { error: `sort debe ser ${SORTS.join(', ')}.` };
  return {
    p_search: String(query.search || '').trim().slice(0, MAX_SEARCH_LENGTH) || null,
    p_brand: brand || null,
    p_view: view,
    p_sort: sort,
  };
}

/** Administrador, servicio y periodo comunes a las tres rutas. `handler` recibe (rpc, range, req, res). */
function adminRoute(name, handler) {
  return async (req, res) => {
    try {
      if (!assertLicenseAdmin(req, res)) return;
      const db = getServiceClient();
      if (!db) {
        return res.status(503).json({
          error: 'Servicio de inteligencia no disponible: falta SUPABASE_SERVICE_ROLE_KEY en el servidor.',
        });
      }
      const range = parseRange(req.query);
      if (range.error) return res.status(400).json({ error: range.error });

      const rpc = async (fn, params) => {
        const { data, error } = await db.rpc(fn, params);
        if (error) throw error;
        return data;
      };
      await handler(rpc, range, req, res);
    } catch (err) {
      if (err?.code === 'PGRST202') return res.json({ ready: false });
      console.error(`slot-intelligence/${name}:`, err);
      res.status(500).json({ error: err?.message || 'Error interno' });
    }
  };
}

router.get('/slot-intelligence/overview', adminRoute('overview', async (rpc, range, req, res) => {
  res.json({ ready: true, ...(await rpc('slot_intelligence_overview', range)) });
}));

router.get('/slot-intelligence/cars', adminRoute('cars', async (rpc, range, req, res) => {
  const filters = parseCarFilters(req.query);
  if (filters.error) return res.status(400).json({ error: filters.error });

  const fetchPage = (page) => rpc('slot_intelligence_car_list', {
    ...range,
    ...filters,
    p_limit: PAGE_SIZE,
    p_offset: (page - 1) * PAGE_SIZE,
  });
  let page = Math.min(MAX_PAGE, Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1));
  let list = await fetchPage(page);
  // La página pedida ya no existe: se vuelve a la primera.
  if (page > 1 && list.rows.length === 0 && list.total > 0) {
    page = 1;
    list = await fetchPage(page);
  }
  res.json({
    ready: true,
    rows: list.rows,
    total: list.total,
    page,
    limit: PAGE_SIZE,
    total_pages: Math.max(1, Math.ceil(list.total / PAGE_SIZE)),
  });
}));

router.get('/slot-intelligence/cars/:id', adminRoute('car', async (rpc, range, req, res) => {
  if (!UUID.test(req.params.id)) return res.status(400).json({ error: 'El id no es un UUID válido.' });
  const detail = await rpc('slot_intelligence_car_detail', { p_item: req.params.id, ...range });
  if (!detail) return res.status(404).json({ error: 'Esa ficha no tiene dueños, ofertas ni búsquedas.' });
  res.json({ ready: true, ...detail });
}));

module.exports = router;
