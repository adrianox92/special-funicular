const { createShortCode: defaultShortCode } = require('./shortCode');
const { normalizeCode, isSpareProduct } = require('./shopAdapters/productParse');
const { POSTGREST_IN_FILTER_CHUNK, chunkArray } = require('./postgrestInFilter');
const { findChrome } = require('./shopAdapters/fetchSlotmaniaPage');

const STOCK_FRESH_MS = 8 * 24 * 60 * 60 * 1000;
/** Mínimo de ofertas guardadas que se revisan por tienda. Sube si hay muchas en stock. */
const RECHECK_PER_SHOP = 40;
/** Días en los que se revisa todo el stock de una tienda sin listado. */
const RECHECK_CYCLE_DAYS = 3;
/** Parte de las revisiones reservada a las agotadas, para ver si han vuelto. */
const RESTOCK_SHARE = 0.25;
const DISCOVER_PER_SHOP = 80;
/** Referencias sin stock conocido en ninguna tienda. Pocas: casi nunca aciertan. */
const BLIND_PER_SHOP = 10;
const RECENT_OFFER_MS = 2 * 24 * 60 * 60 * 1000;
const SHOP_BUDGET_MS = 5 * 60 * 1000;
const MAX_CONSECUTIVE_ERRORS = 5;
/** Ofertas ausentes de un listado que se abren para confirmar. Las demás esperan al día siguiente. */
const CONFIRM_MISSING_LIMIT = 40;
/** Agotadas que se vuelven a abrir al final si sobra tiempo, en tiendas con listReferences. */
const EXTRA_RESTOCK_CHECKS = 60;
const INDEXED_DISCOVER_LIMIT = 200;
const DAY_MS = 24 * 60 * 60 * 1000;

function isPublicOffer(offer, shop, now = new Date()) {
  if (!offer || !offer.in_stock) return false;
  if (!shop || shop.active === false) return false;
  if (!offer.last_checked_at) return false;
  const checked = new Date(offer.last_checked_at).getTime();
  if (Number.isNaN(checked)) return false;
  return now.getTime() - checked <= STOCK_FRESH_MS;
}

function publicOfferCutoff(now = new Date()) {
  return new Date(now.getTime() - STOCK_FRESH_MS).toISOString();
}

function normalizeCurrency(value, fallback = 'EUR') {
  const raw = String(value || fallback || 'EUR').trim().toUpperCase();
  return /^[A-Z]{3}$/.test(raw) ? raw : 'EUR';
}

function normalizePrice(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100) / 100;
}

function normalizeProductUrl(url) {
  const raw = String(url || '').trim();
  if (!/^https?:\/\//i.test(raw)) return null;
  return raw;
}

/**
 * previous_price solo se guarda si queda por encima del precio actual:
 * la tarifa tachada de la tienda, o el último precio nuestro si ha bajado.
 * Una subida borra el tachado. Si el precio no cambia, se conserva el tachado vigente.
 */
function nextOfferPrices({ price, regularPrice, existingPrice, existingPrevious }) {
  const current = normalizePrice(price);
  const regular = normalizePrice(regularPrice);
  const stored = normalizePrice(existingPrice);
  const storedPrevious = normalizePrice(existingPrevious);
  let previous = null;
  if (current != null && regular != null && regular > current) {
    previous = regular;
  } else if (current != null && stored != null && current < stored) {
    previous = stored;
  } else if (current != null && stored != null && current > stored) {
    previous = null;
  } else if (current != null && storedPrevious != null && storedPrevious > current) {
    previous = storedPrevious;
  }
  return { price: current, previous_price: previous };
}

function offerPatchFromHit(hit, shop, nowIso, previousUrl, existing) {
  const productUrl = normalizeProductUrl(hit.productUrl) || previousUrl;
  const prices = nextOfferPrices({
    price: hit.price,
    regularPrice: hit.regularPrice,
    existingPrice: existing?.price,
    existingPrevious: existing?.previous_price,
  });
  return {
    product_url: productUrl,
    price: prices.price,
    previous_price: prices.previous_price,
    currency: normalizeCurrency(hit.currency, shop?.currency),
    in_stock: Boolean(hit.inStock),
    last_checked_at: nowIso,
    last_attempt_at: nowIso,
    last_check_error: null,
    updated_at: nowIso,
  };
}

function skuCode(raw) {
  const text = String(raw || '').replace(/^referencia\s*:\s*/i, '');
  const key = normalizeCode(text);
  return key.length >= 4 ? key : '';
}

function emptyOfferSummary() {
  return {
    shops: 0,
    skipped_shops: 0,
    skipped: [],
    checked: 0,
    discovered: 0,
    out_of_stock: 0,
    errors: 0,
    error_details: [],
    created: [],
    withdrawn: [],
  };
}

function catalogIdentity(row) {
  const nested = row && row.slot_catalog_items;
  const item = Array.isArray(nested) ? nested[0] : nested;
  return {
    catalog_item_id: (row && (row.catalog_item_id || row.id)) || null,
    reference: (row && row.reference) || (item && item.reference) || null,
    model_name: (row && row.model_name) || (item && item.model_name) || null,
    manufacturer: (row && (row.manufacturer || row.brand)) || (item && item.manufacturer) || null,
  };
}

function pushCatalogEvent(list, shop, row, extra) {
  list.push({
    shop: shop?.name || null,
    adapter_key: shop?.adapter_key || null,
    ...catalogIdentity(row),
    ...extra,
  });
}

const MAX_ERROR_DETAILS = 50;

/** Cuenta el fallo y guarda de qué tienda es, para el log y el correo. */
function pushError(summary, shop, step, err) {
  summary.errors += 1;
  if (summary.error_details.length >= MAX_ERROR_DETAILS) return;
  summary.error_details.push({
    shop: shop?.name || null,
    step,
    reason: String((err && err.message) || err || 'Error').slice(0, 200),
  });
}

function skipReason(shop, adapter = null, hasChrome = true) {
  if (!adapter) {
    const key = String(shop?.adapter_key || '').trim();
    if (!key) return 'La tienda no tiene adaptador';
    return `No hay adaptador registrado para «${key}»`;
  }
  if (adapter.requiresChrome && !hasChrome) {
    return 'Esta tienda necesita Chrome y no está instalado';
  }
  return null;
}

/** Fichas con las que se cruza una tienda: todas, o solo las de su marca si el adaptador lo pide. */
function catalogForShop(rows, ownBrand) {
  if (!ownBrand) return rows;
  return (rows || [])
    .filter((row) => ownBrand.name.test(row.manufacturer || ''))
    .map((row) => ({
      ...row,
      aliases: [row.reference, ...(row.aliases || [])]
        .flatMap((code) => [code, String(code || '').replace(ownBrand.prefix, '')]),
    }));
}

function indexCatalog(items) {
  const byCode = new Map();
  const put = (key, item) => {
    if (key && !byCode.has(key)) byCode.set(key, item);
  };
  const putCode = (raw, item) => {
    const key = normalizeCode(raw);
    put(key, item);
    const sideways = key.match(/^RCSW0*(\d+)$/);
    if (sideways) put(`RCSW${Number(sideways[1])}`, item);
  };
  for (const item of items || []) putCode(item.reference, item);
  for (const item of items || []) {
    for (const alias of item.aliases || []) putCode(alias, item);
  }
  return byCode;
}

function catalogItemForSku(byCode, sku) {
  const key = skuCode(sku);
  if (!key) return null;
  if (byCode.has(key)) return byCode.get(key);
  const sideways = key.match(/^RCSW0*(\d+)$/);
  if (!sideways) return null;
  return byCode.get(`RCSW${Number(sideways[1])}`) || null;
}

function eanCode(value) {
  const digits = String(value || '').replace(/\D/g, '').replace(/^0+/, '');
  return digits.length >= 11 ? digits : '';
}

function indexEans(items) {
  const byEan = new Map();
  for (const item of items || []) {
    const key = eanCode(item.ean);
    if (key && !byEan.has(key)) byEan.set(key, item);
  }
  return byEan;
}

function catalogItemForHit(byCode, byEan, hit) {
  return catalogItemForSku(byCode, hit.sku) || byEan.get(eanCode(hit.gtin)) || null;
}

function offerFieldsChanged(existing, patch) {
  if (!existing) return true;
  if (Boolean(existing.in_stock) !== Boolean(patch.in_stock)) return true;
  if (normalizePrice(existing.price) !== normalizePrice(patch.price)) return true;
  if (normalizePrice(existing.previous_price) !== normalizePrice(patch.previous_price)) return true;
  if (normalizeCurrency(existing.currency) !== normalizeCurrency(patch.currency)) return true;
  return String(existing.product_url || '').trim() !== String(patch.product_url || '').trim();
}

function touchPatchFromNow(nowIso) {
  return {
    last_checked_at: nowIso,
    last_attempt_at: nowIso,
    last_check_error: null,
    updated_at: nowIso,
  };
}

function notifyPayload(shop, item, patch, extra = {}) {
  const identity = catalogIdentity(item);
  return {
    id: extra.id || null,
    shop_id: extra.shop_id || shop?.id || null,
    catalog_item_id: extra.catalog_item_id || item?.id || identity.catalog_item_id,
    price: patch.price,
    currency: patch.currency,
    in_stock: patch.in_stock,
    short_code: extra.short_code || null,
    shopName: shop?.name || null,
    reference: identity.reference,
    modelName: identity.model_name,
  };
}

async function flushOfferWrites(io, { inserts, updates, touchIds, nowIso, notifyOffers }) {
  const touchPatch = touchPatchFromNow(nowIso);
  if (typeof io.applyOfferWrites === 'function') {
    await io.applyOfferWrites({ inserts, updates, touchIds, touchPatch, notifyOffers });
    return;
  }
  for (const row of updates) {
    await io.updateOffer(row.id, row.patch);
  }
  for (const row of inserts) {
    await io.insertOffer(row);
  }
  for (const id of touchIds) {
    await io.updateOffer(id, touchPatch);
  }
}

async function syncShopListing({
  shop, adapter, io, nowIso, newShortCode, summary, pauseMs, sleep, onUnmatched,
}) {
  let products;
  try {
    products = await adapter.listProducts();
  } catch (err) {
    pushError(summary, shop, 'Listado entero, sin actualizar', err);
    return;
  }
  if (!Array.isArray(products) || products.length === 0 || !products.some((hit) => skuCode(hit && hit.sku))) {
    pushError(summary, shop, 'Listado entero, sin actualizar', new Error('Listado vacío o sin referencias'));
    return;
  }

  let catalogRows;
  try {
    catalogRows = await io.listCatalogReferences();
  } catch (err) {
    pushError(summary, shop, 'Lectura del catálogo', err);
    return;
  }

  catalogRows = catalogForShop(catalogRows, adapter.ownBrand);
  if (adapter.ownBrand && catalogRows.length === 0) {
    pushError(summary, shop, 'Lectura del catálogo', new Error('No hay fichas de la marca de esta tienda'));
    return;
  }

  let offers;
  try {
    offers = await io.listShopOffers(shop.id);
  } catch (err) {
    pushError(summary, shop, 'Lectura de sus ofertas', err);
    return;
  }

  const byCode = indexCatalog(catalogRows);
  const byEan = indexEans(catalogRows);
  const offerByItem = new Map();
  for (const offer of offers) {
    if (offer?.catalog_item_id) offerByItem.set(offer.catalog_item_id, offer);
  }

  const seen = new Set();
  const inserts = [];
  const updates = [];
  const touchIds = [];
  const notifyOffers = [];

  for (const hit of products) {
    if (isSpareProduct(hit)) continue;
    const item = catalogItemForHit(byCode, byEan, hit);
    if (!item) onUnmatched?.(shop, adapter, hit);
    if (!item || seen.has(item.id) || !normalizeProductUrl(hit.productUrl)) continue;
    seen.add(item.id);
    const existing = offerByItem.get(item.id) || null;
    const patch = offerPatchFromHit(hit, shop, nowIso, hit.productUrl, existing);
    if (existing) {
      if (offerFieldsChanged(existing, patch)) {
        updates.push({ id: existing.id, patch });
        if (existing.in_stock !== false && !patch.in_stock) {
          pushCatalogEvent(summary.withdrawn, shop, item, { product_url: patch.product_url });
        }
        if (patch.in_stock && patch.price != null) {
          notifyOffers.push(notifyPayload(shop, item, patch, {
            id: existing.id,
            short_code: existing.short_code,
          }));
        }
      } else {
        touchIds.push(existing.id);
      }
    } else {
      inserts.push({
        shop_id: shop.id,
        catalog_item_id: item.id,
        ...patch,
        short_code: newShortCode(),
      });
      pushCatalogEvent(summary.created, shop, item, {
        product_url: patch.product_url,
        in_stock: Boolean(patch.in_stock),
      });
      if (patch.in_stock && patch.price != null) {
        notifyOffers.push(notifyPayload(shop, item, patch, {
          short_code: inserts[inserts.length - 1].short_code,
        }));
      }
    }
    if (patch.in_stock) summary.discovered += 1;
    else summary.out_of_stock += 1;
  }

  const toConfirm = [];
  for (const offer of offers) {
    if (seen.has(offer.catalog_item_id)) continue;
    if (offer.in_stock !== false && adapter.confirmMissing) {
      toConfirm.push(offer);
    } else if (offer.in_stock !== false) {
      updates.push({
        id: offer.id,
        patch: {
          in_stock: false,
          last_checked_at: nowIso,
          last_attempt_at: nowIso,
          last_check_error: null,
          updated_at: nowIso,
        },
      });
      summary.out_of_stock += 1;
      pushCatalogEvent(summary.withdrawn, shop, offer, { product_url: offer.product_url });
    } else {
      touchIds.push(offer.id);
    }
  }

  try {
    await flushOfferWrites(io, { inserts, updates, touchIds, nowIso, notifyOffers });
  } catch (err) {
    pushError(summary, shop, 'Guardado de ofertas', err);
  }

  let failures = 0;
  for (const offer of toConfirm.sort(byOldestAttempt).slice(0, CONFIRM_MISSING_LIMIT)) {
    if (failures >= MAX_CONSECUTIVE_ERRORS) break;
    const ok = await recheckOffer({ offer, shop, adapter, io, nowIso, summary });
    failures = ok ? 0 : failures + 1;
    const wait = Math.max(pauseMs, adapter.crawlDelayMs || 0);
    if (wait > 0) await sleep(wait);
  }
}

function byOldestAttempt(left, right) {
  const a = left.last_attempt_at ? new Date(left.last_attempt_at).getTime() : 0;
  const b = right.last_attempt_at ? new Date(right.last_attempt_at).getTime() : 0;
  return a - b;
}

/**
 * Ofertas guardadas que toca revisar en una tienda sin listado: primero las que están
 * en stock (son las que ve el usuario) y una parte reservada para las agotadas.
 */
function pickRechecks(offers, limit = RECHECK_PER_SHOP) {
  const stocked = offers.filter((offer) => offer.in_stock !== false).sort(byOldestAttempt);
  const soldOut = offers.filter((offer) => offer.in_stock === false).sort(byOldestAttempt);
  const reserved = Math.min(soldOut.length, Math.floor(limit * RESTOCK_SHARE));
  const live = stocked.slice(0, Math.max(limit - reserved, Math.ceil(stocked.length / RECHECK_CYCLE_DAYS)));
  return [...live, ...soldOut.slice(0, Math.max(reserved, limit - live.length))];
}

/**
 * Referencias que se buscan hoy en una tienda, sin las que ya tienen oferta en ella:
 * 1. las que acaban de aparecer en stock en otra tienda (hasta la mitad del cupo),
 * 2. el resto de las que están en stock en otra tienda, por turnos desde el cursor,
 * 3. unas pocas sin stock conocido, que cambian cada día.
 * Solo el segundo grupo mueve el cursor.
 */
function pickDiscoveries({
  catalog, knownIds, stockedIds, recentIds, cursor, now, limit, blind,
}) {
  const pending = catalog.filter((item) => item.reference && !knownIds.has(item.id));
  const stocked = pending.filter((item) => stockedIds.has(item.id));
  const unseen = pending.filter((item) => !stockedIds.has(item.id));
  const recent = stocked.filter((item) => recentIds.has(item.id)).slice(0, Math.ceil(limit / 2));
  const taken = new Set(recent.map((item) => item.id));
  const rest = stocked.filter((item) => !taken.has(item.id));
  const next = cursor ? rest.findIndex((item) => item.id > cursor) : 0;
  const start = Math.max(0, next);
  const blindCount = Math.min(blind, unseen.length, limit);
  const turn = [...rest.slice(start), ...rest.slice(0, start)]
    .slice(0, Math.max(0, limit - recent.length - blindCount));
  const fill = Math.min(unseen.length, limit - recent.length - turn.length);
  const offset = unseen.length ? (Math.floor(now.getTime() / DAY_MS) * fill) % unseen.length : 0;
  const unknown = [...unseen.slice(offset), ...unseen.slice(0, offset)].slice(0, fill);
  return [
    ...recent.map((item) => ({ item, movesCursor: false })),
    ...turn.map((item) => ({ item, movesCursor: true })),
    ...unknown.map((item) => ({ item, movesCursor: false })),
  ];
}

async function recheckOffer({ offer, shop, adapter, io, nowIso, summary }) {
  try {
    const hit = await adapter.checkProduct(offer.product_url);
    const patch = hit
      ? offerPatchFromHit(hit, shop, nowIso, offer.product_url, offer)
      : { in_stock: false, ...touchPatchFromNow(nowIso) };
    if (hit && !patch.product_url) throw new Error('URL de producto inválida');
    await io.updateOffer(offer.id, patch);
    if (patch.in_stock) summary.checked += 1;
    else {
      summary.out_of_stock += 1;
      if (offer.in_stock !== false) {
        pushCatalogEvent(summary.withdrawn, shop, offer, { product_url: offer.product_url });
      }
    }
    return true;
  } catch (err) {
    pushError(summary, shop, `Revisión de ${offer.product_url}`, err);
    try {
      await io.updateOffer(offer.id, {
        last_attempt_at: nowIso,
        last_check_error: String(err.message || err).slice(0, 500),
        updated_at: nowIso,
      });
    } catch {
      /* el siguiente lote lo reintenta */
    }
    return false;
  }
}

async function discoverOffer({ item, productUrl, shop, adapter, io, nowIso, newShortCode, summary }) {
  try {
    const hit = productUrl
      ? await adapter.checkProduct(productUrl)
      : await adapter.findByReference({
        reference: item.reference,
        ean: item.ean ?? null,
        brand: item.manufacturer ?? null,
      });
    if (hit && normalizeProductUrl(hit.productUrl)) {
      const patch = offerPatchFromHit(hit, shop, nowIso, hit.productUrl, null);
      await io.insertOffer({
        shop_id: shop.id,
        catalog_item_id: item.id,
        ...patch,
        short_code: newShortCode(),
      });
      pushCatalogEvent(summary.created, shop, item, {
        product_url: patch.product_url,
        in_stock: Boolean(patch.in_stock),
      });
      if (patch.in_stock) summary.discovered += 1;
      else summary.out_of_stock += 1;
    }
    return true;
  } catch (err) {
    pushError(summary, shop, `Búsqueda de ${item.reference}`, err);
    return false;
  }
}

/** Coches del catálogo que la tienda lista y aún no tienen oferta en ella, con su URL. */
async function pickListed({ shop, adapter, catalog, knownIds, onUnmatched }) {
  const byCode = indexCatalog(catalog);
  const byEan = indexEans(catalog);
  const taken = new Set(knownIds);
  const queue = [];
  for (const hit of await adapter.listReferences()) {
    if (isSpareProduct(hit)) continue;
    const item = catalogItemForHit(byCode, byEan, hit);
    if (!item) onUnmatched?.(shop, adapter, hit);
    if (!item || taken.has(item.id)) continue;
    taken.add(item.id);
    queue.push({ item, productUrl: hit.productUrl, movesCursor: false });
  }
  return queue.slice(0, INDEXED_DISCOVER_LIMIT);
}

/** Tienda sin listado: revisa lo guardado y busca referencias nuevas hasta agotar su tiempo. */
async function syncSearchShop({
  shop, adapter, io, now, nowIso, stockedIds, recentIds, recheckPerShop, discoverPerShop,
  blindPerShop, shopBudgetMs, clock, pauseMs, sleep, newShortCode, summary, onUnmatched,
}) {
  const deadline = clock() + shopBudgetMs;
  const [offers, catalog] = await Promise.all([
    io.listShopOffers(shop.id),
    io.listCatalogReferences(),
  ]);
  let failures = 0;
  const canContinue = () => failures < MAX_CONSECUTIVE_ERRORS && clock() < deadline;
  const settle = async (ok) => {
    failures = ok ? 0 : failures + 1;
    if (pauseMs > 0) await sleep(pauseMs);
  };

  const rechecks = pickRechecks(offers, recheckPerShop);
  for (const offer of rechecks) {
    if (!canContinue()) break;
    await settle(await recheckOffer({ offer, shop, adapter, io, nowIso, summary }));
  }

  const knownIds = new Set(offers.map((offer) => offer.catalog_item_id));
  let queue = null;
  if (typeof adapter.listReferences === 'function') {
    try {
      queue = await pickListed({ shop, adapter, catalog, knownIds, onUnmatched });
    } catch (err) {
      // Sin el índice se sigue por búsqueda, como en las demás.
      pushError(summary, shop, 'Listado de referencias (se ha seguido por búsqueda)', err);
    }
  }
  const indexed = Boolean(queue);
  if (!queue) {
    queue = pickDiscoveries({
      catalog,
      knownIds,
      stockedIds,
      recentIds,
      cursor: shop.discover_after_id || null,
      now,
      limit: discoverPerShop,
      blind: blindPerShop,
    });
  }
  let cursor = null;
  for (const { item, productUrl, movesCursor } of queue) {
    if (!canContinue()) break;
    const ok = await discoverOffer({
      item, productUrl, shop, adapter, io, nowIso, newShortCode, summary,
    });
    if (ok && movesCursor) cursor = item.id;
    await settle(ok);
  }
  if (cursor) await io.setDiscoverCursor(shop.id, cursor);
  if (!indexed) return;

  const done = new Set(rechecks.map((offer) => offer.id));
  const soldOut = offers
    .filter((offer) => offer.in_stock === false && !done.has(offer.id))
    .sort(byOldestAttempt)
    .slice(0, EXTRA_RESTOCK_CHECKS);
  for (const offer of soldOut) {
    if (!canContinue()) break;
    await settle(await recheckOffer({ offer, shop, adapter, io, nowIso, summary }));
  }
}

/**
 * Lote del cron. Primero las tiendas con listProducts, que se refrescan enteras y de una
 * en una por memoria (salvo las que piden pausas largas, que van en paralelo). Después las demás, a la vez entre ellas (cada una es otra web) y con
 * un tope de tiempo por tienda: revisan sus ofertas y buscan las referencias que ya
 * sabemos en stock en otra tienda.
 * Un fallo de red no pone in_stock en true ni mueve last_checked_at.
 * Si un listado falla a medias, no se marcan como agotadas las ofertas que faltan.
 * `onUnmatched(shop, adapter, hit)` recibe los productos que no son recambios y no casan con
 * ninguna ficha, para buscar novedades (ver catalogNews.js).
 */
async function runShopOfferBatch({
  io,
  getAdapter,
  now = new Date(),
  recheckPerShop = RECHECK_PER_SHOP,
  discoverPerShop = DISCOVER_PER_SHOP,
  blindPerShop = BLIND_PER_SHOP,
  shopBudgetMs = SHOP_BUDGET_MS,
  clock = Date.now,
  pauseMs = 0,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  newShortCode = defaultShortCode,
  chromeAvailable = () => Boolean(findChrome()),
  onUnmatched = null,
}) {
  const summary = emptyOfferSummary();
  const catalogMemo = { rows: null, pending: null };
  const ioCached = {
    ...io,
    async listCatalogReferences() {
      if (catalogMemo.rows) return catalogMemo.rows;
      if (!catalogMemo.pending) {
        catalogMemo.pending = io.listCatalogReferences().then((rows) => {
          catalogMemo.rows = rows;
          return rows;
        });
      }
      return catalogMemo.pending;
    },
  };

  const shops = await ioCached.listActiveShops();
  const hasChrome = Boolean(chromeAvailable());
  const runnable = [];
  for (const shop of shops) {
    const adapter = getAdapter(shop.adapter_key);
    const reason = skipReason(shop, adapter, hasChrome);
    if (reason) {
      summary.skipped.push({
        name: shop.name || null,
        adapter_key: shop.adapter_key || null,
        reason,
      });
    } else {
      runnable.push(shop);
    }
  }
  summary.skipped_shops = summary.skipped.length;
  summary.shops = runnable.length;
  if (runnable.length === 0) return summary;

  const searchShops = [];
  const listingShops = [];
  for (const shop of runnable) {
    const adapter = getAdapter(shop.adapter_key);
    if (typeof adapter.listProducts === 'function') listingShops.push(shop);
    else searchShops.push(shop);
  }
  const nowIso = now.toISOString();

  const syncListing = (shop) => syncShopListing({
    shop,
    adapter: getAdapter(shop.adapter_key),
    io: ioCached,
    nowIso,
    newShortCode,
    summary,
    pauseMs,
    sleep,
    onUnmatched,
  });
  // Una tienda que pide pausas largas pasa casi todo el rato esperando: va aparte.
  const isSlow = (shop) => (getAdapter(shop.adapter_key).crawlDelayMs || 0) > 0;
  const slowListings = Promise.all(listingShops.filter(isSlow).map(syncListing));
  for (const shop of listingShops) {
    if (!isSlow(shop)) await syncListing(shop);
  }
  if (searchShops.length === 0) {
    await slowListings;
    return summary;
  }

  const stockedIds = new Set();
  const recentIds = new Set();
  try {
    for (const offer of await io.listStockedOffers(publicOfferCutoff(now))) {
      stockedIds.add(offer.catalog_item_id);
      const created = new Date(offer.created_at || 0).getTime();
      if (now.getTime() - created <= RECENT_OFFER_MS) recentIds.add(offer.catalog_item_id);
    }
  } catch (err) {
    pushError(summary, null, 'Lectura de ofertas en stock', err);
  }

  await Promise.all(searchShops.map(async (shop) => {
    try {
      await syncSearchShop({
        shop,
        adapter: getAdapter(shop.adapter_key),
        io: ioCached,
        now,
        nowIso,
        stockedIds,
        recentIds,
        recheckPerShop,
        discoverPerShop,
        blindPerShop,
        shopBudgetMs,
        clock,
        pauseMs,
        sleep,
        newShortCode,
        summary,
        onUnmatched,
      });
    } catch (err) {
      pushError(summary, shop, 'Tienda entera', err);
    }
  }));
  await slowListings;

  return summary;
}

/**
 * Búsqueda de una sola referencia, para probar una tienda sin recorrer el catálogo.
 * No mueve el cursor de descubrimiento.
 */
async function runShopOfferLookup({
  io,
  getAdapter,
  reference,
  now = new Date(),
  pauseMs = 0,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  newShortCode = defaultShortCode,
  chromeAvailable = () => Boolean(findChrome()),
}) {
  const item = await io.findCatalogItemByReference(reference);
  const summary = {
    found: Boolean(item),
    reference: item?.reference || String(reference || ''),
    catalog_item_id: item?.id || null,
    shops: 0,
    matched: 0,
    out_of_stock: 0,
    skipped_shops: 0,
    errors: 0,
    discontinued: Boolean(item?.discontinued),
  };
  if (!item || item.discontinued) return summary;

  const shops = await io.listActiveShops();
  const nowIso = now.toISOString();
  const hasChrome = Boolean(chromeAvailable());
  for (const shop of shops) {
    const adapter = getAdapter(shop.adapter_key);
    if (skipReason(shop, adapter, hasChrome)) {
      summary.skipped_shops += 1;
      continue;
    }
    summary.shops += 1;
    try {
      const hit = await adapter.findByReference({
        reference: item.reference,
        ean: item.ean ?? null,
        brand: item.brand ?? null,
      });
      if (!hit || !normalizeProductUrl(hit.productUrl)) continue;
      const existing = await io.findOffer(shop.id, item.id);
      const patch = offerPatchFromHit(hit, shop, nowIso, hit.productUrl, existing);
      if (existing) {
        await io.updateOffer(existing.id, patch);
      } else {
        await io.insertOffer({
          shop_id: shop.id,
          catalog_item_id: item.id,
          ...patch,
          short_code: newShortCode(),
        });
      }
      if (patch.in_stock) summary.matched += 1;
      else summary.out_of_stock += 1;
    } catch {
      summary.errors += 1;
    }
    if (pauseMs > 0) await sleep(pauseMs);
  }
  return summary;
}

function createSupabaseShopOfferIo(admin, { createShortCode } = {}) {
  let catalogReferencesCache = null;
  let watchBundle = null;
  let watchBundlePromise = null;

  async function getWatchBundle() {
    if (watchBundle) return watchBundle;
    if (!watchBundlePromise) {
      watchBundlePromise = (async () => {
        const { loadPriceWatchBundle } = require('./priceWatchMatch');
        watchBundle = await loadPriceWatchBundle(admin);
        return watchBundle;
      })().catch((err) => {
        watchBundlePromise = null;
        throw err;
      });
    }
    return watchBundlePromise;
  }

  async function notifyPriceWatches(offerId, offerRow, meta) {
    try {
      const bundle = await getWatchBundle();
      if (!bundle.watches.length) return;
      const { matchOfferToWatchesWithBundle, matchStoredOffer } = require('./priceWatchMatch');
      if (offerRow?.id && offerRow.shop_id && offerRow.catalog_item_id) {
        await matchOfferToWatchesWithBundle(admin, bundle, offerRow, meta || {});
        return;
      }
      await matchStoredOffer(admin, offerId);
    } catch (err) {
      console.error('[price-watch]', err && err.message ? err.message : err);
    }
  }

  async function notifyOfferList(offers) {
    for (const row of offers || []) {
      if (!row?.in_stock || row.price == null || !row.id) continue;
      await notifyPriceWatches(row.id, row, {
        shopName: row.shopName,
        reference: row.reference,
        modelName: row.modelName,
      });
    }
  }

  async function updateRowsByPatch(updates) {
    const groups = new Map();
    for (const row of updates || []) {
      const key = JSON.stringify(row.patch);
      if (!groups.has(key)) groups.set(key, { patch: row.patch, ids: [] });
      groups.get(key).ids.push(row.id);
    }
    for (const group of groups.values()) {
      for (const ids of chunkArray(group.ids, POSTGREST_IN_FILTER_CHUNK)) {
        const { error } = await admin.from('catalog_shop_offers').update(group.patch).in('id', ids);
        if (error) throw new Error(error.message);
      }
    }
  }

  async function insertOfferRows(rows) {
    const inserted = [];
    for (const chunk of chunkArray(rows, POSTGREST_IN_FILTER_CHUNK)) {
      const { data, error } = await admin
        .from('catalog_shop_offers')
        .insert(chunk)
        .select('id, shop_id, catalog_item_id, price, currency, in_stock, short_code');
      if (!error) {
        inserted.push(...(data || []));
        continue;
      }
      const msg = `${error.message || ''} ${error.details || ''}`;
      const shortCollision = error.code === '23505' && /short_code/i.test(msg);
      if (!shortCollision) throw new Error(error.message);
      for (const row of chunk) {
        const short_code = createShortCode ? createShortCode() : row.short_code;
        const { data: one, error: oneErr } = await admin
          .from('catalog_shop_offers')
          .insert({ ...row, short_code })
          .select('id, shop_id, catalog_item_id, price, currency, in_stock, short_code')
          .maybeSingle();
        if (oneErr) throw new Error(oneErr.message);
        if (one) inserted.push(one);
      }
    }
    return inserted;
  }

  async function brandNames(ids) {
    const brandIds = [...new Set((ids || []).filter(Boolean))];
    const brands = new Map();
    for (let index = 0; index < brandIds.length; index += 200) {
      const chunk = brandIds.slice(index, index + 200);
      const { data, error } = await admin
        .from('slot_catalog_brands')
        .select('id, name')
        .in('id', chunk);
      if (error) throw new Error(error.message);
      for (const brand of data || []) brands.set(brand.id, brand.name);
    }
    return brands;
  }

  function itemOf(row) {
    const nested = row && row.slot_catalog_items;
    return Array.isArray(nested) ? nested[0] : nested;
  }

  return {
    async listActiveShops() {
      const { data, error } = await admin
        .from('catalog_shops')
        .select('id, name, country_code, adapter_key, currency, active, discover_after_id')
        .eq('active', true);
      if (error) throw new Error(error.message);
      return data || [];
    },

    /** Ofertas visibles ahora mismo, de cualquier tienda activa. */
    async listStockedOffers(cutoffIso) {
      const rows = [];
      const pageSize = 1000;
      for (let from = 0; ; from += pageSize) {
        const { data, error } = await admin
          .from('catalog_shop_offers')
          .select('id, catalog_item_id, created_at, catalog_shops!inner(active)')
          .eq('in_stock', true)
          .eq('catalog_shops.active', true)
          .gte('last_checked_at', cutoffIso)
          .order('id', { ascending: true })
          .range(from, from + pageSize - 1);
        if (error) throw new Error(error.message);
        rows.push(...(data || []));
        if (!data || data.length < pageSize) break;
      }
      return rows;
    },

    async updateOffer(id, patch, offerRow) {
      const { error } = await admin.from('catalog_shop_offers').update(patch).eq('id', id);
      if (error) throw new Error(error.message);
      if (patch.in_stock && patch.price != null) {
        await notifyPriceWatches(id, offerRow ? { id, ...offerRow, ...patch } : null);
      }
    },

    async applyOfferWrites({ inserts, updates, touchIds, touchPatch, notifyOffers }) {
      if (touchIds?.length) {
        for (const ids of chunkArray(touchIds, POSTGREST_IN_FILTER_CHUNK)) {
          const { error } = await admin.from('catalog_shop_offers').update(touchPatch).in('id', ids);
          if (error) throw new Error(error.message);
        }
      }
      if (updates?.length) await updateRowsByPatch(updates);
      let inserted = [];
      if (inserts?.length) inserted = await insertOfferRows(inserts);
      const byItem = new Map(inserted.map((row) => [`${row.shop_id}:${row.catalog_item_id}`, row]));
      const toNotify = (notifyOffers || []).map((row) => {
        if (row.id) return row;
        const saved = byItem.get(`${row.shop_id}:${row.catalog_item_id}`);
        return saved ? { ...row, ...saved } : row;
      });
      await notifyOfferList(toNotify);
    },

    async findOffer(shopId, catalogItemId) {
      const { data, error } = await admin
        .from('catalog_shop_offers')
        .select('id, short_code, price, previous_price, in_stock')
        .eq('shop_id', shopId)
        .eq('catalog_item_id', catalogItemId)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return data;
    },

    async insertOffer(row) {
      const shortFromCaller = row.short_code;
      let lastError = null;
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const short_code = attempt === 0 && shortFromCaller
          ? shortFromCaller
          : (createShortCode ? createShortCode() : shortFromCaller);
        const { data, error } = await admin
          .from('catalog_shop_offers')
          .insert({ ...row, short_code })
          .select('id')
          .maybeSingle();
        if (!error) {
          if (data?.id && row.in_stock && row.price != null) {
            await notifyPriceWatches(data.id, { id: data.id, ...row, short_code });
          }
          return short_code;
        }
        lastError = error;
        const msg = `${error.message || ''} ${error.details || ''}`;
        const shortCollision = error.code === '23505' && /short_code/i.test(msg);
        if (!shortCollision) throw new Error(error.message);
      }
      throw new Error(lastError?.message || 'No se pudo generar un código corto');
    },

    async findCatalogItemByReference(reference) {
      const wanted = String(reference || '').trim();
      if (!wanted) return null;
      const { data, error } = await admin
        .from('slot_catalog_items')
        .select('id, reference, ean, manufacturer_id, discontinued')
        .ilike('reference', wanted)
        .limit(1)
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!data) return null;
      let brand = null;
      if (data.manufacturer_id) {
        const { data: brandRow, error: brandError } = await admin
          .from('slot_catalog_brands')
          .select('name')
          .eq('id', data.manufacturer_id)
          .maybeSingle();
        if (brandError) throw new Error(brandError.message);
        brand = brandRow?.name || null;
      }
      return {
        id: data.id,
        reference: data.reference,
        ean: data.ean ?? null,
        brand,
        discontinued: Boolean(data.discontinued),
      };
    },

    async listCatalogReferences() {
      if (catalogReferencesCache) return catalogReferencesCache;
      const rows = [];
      const pageSize = 1000;
      for (let from = 0; ; from += pageSize) {
        const { data, error } = await admin
          .from('slot_catalog_items')
          .select('id, reference, ean, model_name, manufacturer_id')
          .eq('discontinued', false)
          .order('id', { ascending: true })
          .range(from, from + pageSize - 1);
        if (error) throw new Error(error.message);
        rows.push(...(data || []));
        if (!data || data.length < pageSize) break;
      }
      const brands = await brandNames(rows.map((row) => row.manufacturer_id));
      const aliasByItem = new Map();
      const aliasPageSize = 1000;
      for (let from = 0; ; from += aliasPageSize) {
        const { data: aliasRows, error: aliasError } = await admin
          .from('slot_catalog_item_aliases')
          .select('id, catalog_item_id, alias_reference')
          .order('id', { ascending: true })
          .range(from, from + aliasPageSize - 1);
        if (aliasError) throw new Error(aliasError.message);
        for (const alias of aliasRows || []) {
          const list = aliasByItem.get(alias.catalog_item_id) || [];
          list.push(alias.alias_reference);
          aliasByItem.set(alias.catalog_item_id, list);
        }
        if (!aliasRows || aliasRows.length < aliasPageSize) break;
      }
      catalogReferencesCache = rows.map((row) => ({
        ...row,
        manufacturer: brands.get(row.manufacturer_id) || null,
        aliases: aliasByItem.get(row.id) || [],
      }));
      return catalogReferencesCache;
    },

    async listShopOffers(shopId) {
      const rows = [];
      const pageSize = 1000;
      for (let from = 0; ; from += pageSize) {
        const { data, error } = await admin
          .from('catalog_shop_offers')
          .select('id, shop_id, catalog_item_id, product_url, price, previous_price, currency, in_stock, short_code, last_attempt_at, slot_catalog_items!inner(reference, model_name, manufacturer_id, discontinued)')
          .eq('shop_id', shopId)
          .eq('slot_catalog_items.discontinued', false)
          .order('id', { ascending: true })
          .range(from, from + pageSize - 1);
        if (error) throw new Error(error.message);
        rows.push(...(data || []));
        if (!data || data.length < pageSize) break;
      }
      const brands = await brandNames(rows.map((row) => itemOf(row)?.manufacturer_id));
      return rows.map((row) => {
        const item = itemOf(row);
        if (!item) return row;
        return {
          ...row,
          slot_catalog_items: {
            ...item,
            manufacturer: brands.get(item.manufacturer_id) || null,
          },
        };
      });
    },

    async setDiscoverCursor(shopId, discoverAfterId) {
      const { error } = await admin
        .from('catalog_shops')
        .update({
          discover_after_id: discoverAfterId,
          updated_at: new Date().toISOString(),
        })
        .eq('id', shopId);
      if (error) throw new Error(error.message);
    },
  };
}

module.exports = {
  STOCK_FRESH_MS,
  RECHECK_PER_SHOP,
  DISCOVER_PER_SHOP,
  pickRechecks,
  pickDiscoveries,
  isPublicOffer,
  publicOfferCutoff,
  normalizeCurrency,
  normalizePrice,
  normalizeProductUrl,
  nextOfferPrices,
  indexCatalog,
  runShopOfferBatch,
  runShopOfferLookup,
  createSupabaseShopOfferIo,
  emptyOfferSummary,
  offerFieldsChanged,
  flushOfferWrites,
};
