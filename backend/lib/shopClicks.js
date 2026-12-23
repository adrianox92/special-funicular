/**
 * Clics del acortador /go/:code para el panel de administración.
 * user_id solo llega si quien pulsó tenía la sesión abierta en la web.
 */

const { displayNameFromAuthUser } = require('./clubMembers');

const CLICK_PAGE_SIZE = 1000;
const MAX_CLICK_PAGES = 200;

const CLICK_SELECT = 'id, offer_id, user_id, clicked_at, catalog_shop_offers!inner('
  + 'id, shop_id, catalog_item_id, product_url, short_code, in_stock, '
  + 'catalog_shops!inner(id, name, country_code), '
  + 'slot_catalog_items!inner(id, reference, model_name, manufacturer_id))';

function escapeIlike(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}

function one(embed) {
  return (Array.isArray(embed) ? embed[0] : embed) || null;
}

/** Filtros comunes de tienda, marca y referencia sobre una consulta con CLICK_SELECT. */
function applyClickFilters(query, { from, to, shopId, brandId, reference, who }) {
  let next = query.gte('clicked_at', from).lt('clicked_at', to);
  if (shopId) next = next.eq('catalog_shop_offers.shop_id', shopId);
  if (brandId) next = next.eq('catalog_shop_offers.slot_catalog_items.manufacturer_id', brandId);
  if (reference) {
    next = next.ilike('catalog_shop_offers.slot_catalog_items.reference', `%${escapeIlike(reference)}%`);
  }
  if (who === 'user') next = next.not('user_id', 'is', null);
  if (who === 'anon') next = next.is('user_id', null);
  return next;
}

/** PostgREST corta en 1000 filas: hay que pedirlas por tramos para no contar de menos. */
async function fetchClicks(db, filters) {
  const rows = [];
  for (let page = 0; page < MAX_CLICK_PAGES; page += 1) {
    const from = page * CLICK_PAGE_SIZE;
    // eslint-disable-next-line no-await-in-loop
    const { data, error } = await applyClickFilters(
      db.from('catalog_shop_offer_clicks').select(CLICK_SELECT),
      filters,
    )
      .order('clicked_at', { ascending: false })
      .order('id', { ascending: true })
      .range(from, from + CLICK_PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data || []));
    if (!data || data.length < CLICK_PAGE_SIZE) break;
  }
  return rows;
}

/** Agrupa los clics por oferta y por tienda, separando los de usuarios con sesión. */
function summarizeClicks(clicks) {
  const byOffer = new Map();
  const byShop = new Map();
  const users = new Set();
  let userClicks = 0;

  for (const click of clicks) {
    const offer = one(click.catalog_shop_offers);
    if (!offer) continue;
    const shop = one(offer.catalog_shops);
    const known = Boolean(click.user_id);
    if (known) {
      userClicks += 1;
      users.add(click.user_id);
    }

    let row = byOffer.get(offer.id);
    if (!row) {
      const item = one(offer.slot_catalog_items);
      row = {
        offer_id: offer.id,
        short_code: offer.short_code,
        product_url: offer.product_url,
        in_stock: offer.in_stock,
        click_count: 0,
        user_click_count: 0,
        shop_id: shop?.id ?? offer.shop_id,
        shop_name: shop?.name ?? null,
        country_code: shop?.country_code ?? null,
        manufacturer_id: item?.manufacturer_id ?? null,
        catalog_item: item
          ? { id: item.id, reference: item.reference, model_name: item.model_name }
          : null,
      };
      byOffer.set(offer.id, row);
    }
    row.click_count += 1;
    if (known) row.user_click_count += 1;

    if (shop) {
      const total = byShop.get(shop.id) || {
        shop_id: shop.id,
        shop_name: shop.name,
        country_code: shop.country_code,
        click_count: 0,
        user_click_count: 0,
      };
      total.click_count += 1;
      if (known) total.user_click_count += 1;
      byShop.set(shop.id, total);
    }
  }

  const byClicks = (a, b) => b.click_count - a.click_count;
  return {
    stats: [...byOffer.values()].sort(byClicks),
    shops: [...byShop.values()].sort(byClicks),
    totals: {
      clicks: clicks.length,
      user_clicks: userClicks,
      anonymous_clicks: clicks.length - userClicks,
      users: users.size,
    },
  };
}

/** Nombre y email de los usuarios indicados. Un usuario que no se puede leer queda sin datos. */
async function loadClickUsers(db, ids) {
  const unique = [...new Set((ids || []).filter(Boolean))];
  const users = new Map();
  await Promise.all(unique.map(async (id) => {
    try {
      const { data, error } = await db.auth.admin.getUserById(id);
      const user = data?.user;
      if (error || !user) return;
      users.set(id, { id, name: displayNameFromAuthUser(user), email: user.email || null });
    } catch (err) {
      console.warn('[shop-clicks] usuario no disponible:', err.message);
    }
  }));
  return users;
}

function clickLogRow(click, users, brands) {
  const offer = one(click.catalog_shop_offers);
  const shop = one(offer?.catalog_shops);
  const item = one(offer?.slot_catalog_items);
  return {
    id: click.id,
    clicked_at: click.clicked_at,
    user: click.user_id
      ? users.get(click.user_id) || { id: click.user_id, name: null, email: null }
      : null,
    shop_name: shop?.name ?? null,
    catalog_item: item
      ? {
        id: item.id,
        reference: item.reference,
        model_name: item.model_name,
        manufacturer: brands.get(item.manufacturer_id) || null,
      }
      : null,
  };
}

module.exports = {
  CLICK_SELECT,
  escapeIlike,
  applyClickFilters,
  fetchClicks,
  summarizeClicks,
  loadClickUsers,
  clickLogRow,
};
