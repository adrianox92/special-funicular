const { fetchShopPage } = require('./fetchShopPage');
const {
  sameSku,
  normalizeCode,
  absoluteUrl,
  itemListUrls,
  productListCards,
  cardProductUrl,
  textHasCode,
  anchorsWithCode,
  productAnchors,
  parseJsonLdProduct,
  parseEuroAmount,
  parseWooProduct,
  parseEvotecProduct,
  parseDataProduct,
  searchQueries,
  enrichShopProduct,
  isSpareProduct,
} = require('./productParse');

const MAX_CANDIDATES = 3;

/**
 * Copia el texto. Un capture de regexp o un trim() sin espacios es un recorte
 * del HTML entero: mientras viva la URL, V8 no suelta la página. En un listado
 * de cientos de páginas eso pasa de los 512 MB de Render y el cron muere
 * antes de enviar el resumen.
 */
function ownText(value) {
  const text = String(value ?? '');
  return text ? Buffer.from(text).toString() : '';
}

function hitMatches(hit, { reference, ean }) {
  if (!hit) return false;
  if (sameSku(hit.sku, reference)) return true;
  const gtin = String(hit.gtin || '').replace(/\D/g, '');
  const wanted = String(ean || '').replace(/\D/g, '');
  return Boolean(gtin && wanted && gtin === wanted);
}

function toPublicHit(hit) {
  const publicHit = {
    productUrl: hit.productUrl,
    price: hit.price,
    currency: hit.currency || 'EUR',
    inStock: Boolean(hit.inStock),
  };
  if (hit.regularPrice != null) publicHit.regularPrice = hit.regularPrice;
  return publicHit;
}

function createShopAdapter(config, deps = {}) {
  const fetchPage = deps.fetchPage || fetchShopPage;

  async function readProduct(url) {
    const html = await fetchPage(url);
    if (!html) return null;
    const parsed = config.parse(html, url);
    if (!parsed || !parsed.productUrl) {
      throw new Error('No se ha podido leer la ficha');
    }
    const hit = enrichShopProduct(parsed, html);
    if (isSpareProduct(hit)) return null;
    return hit;
  }

  return {
    key: config.key,
    async findByReference({ reference, ean }) {
      let lastError = null;
      let readOk = false;
      if (config.lookup) {
        let lookupOk = false;
        for (const query of searchQueries(reference, ean)) {
          try {
            const hit = await config.lookup(fetchPage, query);
            lookupOk = true;
            if (hit && !isSpareProduct(hit) && hitMatches(hit, { reference, ean })) return toPublicHit(hit);
          } catch (err) {
            lastError = err;
          }
        }
        if (config.lookupOnly) {
          if (!lookupOk && lastError) throw lastError;
          return null;
        }
      }
      for (const query of searchQueries(reference, ean)) {
        const searchHtml = await fetchPage(config.searchUrl(query));
        if (!searchHtml) continue;
        const candidates = config.candidates(searchHtml, query).slice(0, MAX_CANDIDATES);
        for (const candidate of candidates) {
          try {
            const hit = await readProduct(candidate);
            readOk = true;
            if (hit && hitMatches(hit, { reference, ean })) return toPublicHit(hit);
          } catch (err) {
            lastError = err;
          }
        }
      }
      if (!readOk && lastError) throw lastError;
      return null;
    },
    async checkProduct(productUrl) {
      const url = absoluteUrl(productUrl, config.origin);
      if (!url) throw new Error('URL de producto inválida');
      const hit = await readProduct(url);
      return hit ? toPublicHit(hit) : null;
    },
  };
}

/**
 * confirmMissing: el listado puede no traer todos los coches de la tienda, así que una
 * oferta que falte se comprueba en su ficha antes de retirarla.
 * crawlDelayMs: pausa entre páginas de una tienda lenta o que la pide en su robots.txt. Se lee
 * en paralelo a las demás.
 * requiresChrome: el cron general omite la tienda si Chrome no está instalado
 * (Slotmania y Cloudflare en el runtime nativo de Render). El adaptador sigue
 * funcionando en una máquina con Chrome.
 */
function withListProducts(adapter, listProducts, {
  confirmMissing = false,
  crawlDelayMs = 0,
  requiresChrome = false,
} = {}) {
  if (!listProducts) return adapter;
  return {
    ...adapter,
    confirmMissing,
    crawlDelayMs,
    requiresChrome,
    listProducts: () => listProducts(fetchShopPage),
  };
}

function evotecCandidates(html, query) {
  const urls = [];
  for (const card of productListCards(html)) {
    if (!textHasCode(card, query)) continue;
    const url = cardProductUrl(card, 'https://evotecshop.com');
    if (url) urls.push(url);
  }
  return [...new Set(urls)];
}

/**
 * Categorías de coches de Evotec. La categoría padre sale vacía, y «reserva» y
 * «próximas novedades» solo tienen coches que aún no se pueden comprar.
 */
const EVOTEC_CAR_CATEGORIES = [
  '24-gt', '25-lmp', '26-f-1', '27-turismos', '28-clasicos', '29-rally', '30-raid',
  '31-road-car', '32-camiones', '52-coches-grz-1-24', '92-coleccionismo',
  '284-coches-sc-gt-1-24', '289-group-5', '293-raid', '295-formula-1',
  '308-f1-klasse-1-1-24', '320-coches-brm-tts', '323-formula-1-nsr-86-89',
];
const EVOTEC_PAGE_SIZE = 100;
const EVOTEC_MAX_PAGES = 20;

function evotecListingHits(html) {
  const hits = [];
  for (const card of productListCards(html)) {
    const url = cardProductUrl(card, 'https://evotecshop.com');
    const sku = card.match(/\(Ref\.:\s*([^)]+)\)/i);
    if (!url || !sku || !sku[1].trim()) continue;
    const name = card.match(/<h3>\s*<a[^>]*title="([^"]*)"/i);
    const price = card.match(/class="price"[^>]*>\s*([^<]+)/i);
    const status = card.match(/class="availability"[^>]*>\s*([^<]*)/i);
    hits.push({
      productUrl: ownText(url),
      sku: ownText(sku[1].trim()),
      name: ownText(name ? name[1].trim() : ''),
      price: parseEuroAmount(price && price[1]),
      currency: 'EUR',
      // El botón de compra solo lleva enlace si hay unidades. Una reserva no tiene ninguno.
      inStock: /<a\b[^>]*\bajax_add_to_cart_button\b/i.test(card)
        && !/out of stock|agotado/i.test(status ? status[1] : ''),
    });
  }
  return hits;
}

async function listEvotecCatalog(fetchPage) {
  const products = [];
  const seen = new Set();
  for (const category of EVOTEC_CAR_CATEGORIES) {
    for (let page = 1; page <= EVOTEC_MAX_PAGES; page += 1) {
      const url = `https://evotecshop.com/en/${category}?n=${EVOTEC_PAGE_SIZE}${page > 1 ? `&p=${page}` : ''}`;
      const raw = await fetchPage(url);
      // Una categoría retirada no invalida las demás: lo que falte se confirma en su ficha.
      if (!raw) break;
      const hits = evotecListingHits(raw);
      if (hits.length === 0 && page > 1) throw new Error('Listado Evotec incompleto');
      for (const hit of hits) {
        if (seen.has(hit.productUrl)) continue;
        seen.add(hit.productUrl);
        products.push(hit);
      }
      if (!new RegExp(`[?&;]p=${page + 1}(?!\\d)`).test(raw)) break;
      if (page === EVOTEC_MAX_PAGES) throw new Error('Listado Evotec incompleto');
    }
  }
  if (products.length === 0) throw new Error('Listado Evotec vacío');
  return products;
}

/** Las categorías de coches. Su robots.txt no permite cambiar el tamaño de página ni filtrar. */
const MINISTRY_CAR_CATEGORIES = ['48-coches-slot', '52-coches-1-24', '53-coches-1-43'];
const MINISTRY_MAX_PAGES = 40;

function ministryListingHits(html) {
  const hits = [];
  for (const card of String(html || '').split(/<article[^>]*\bproduct-miniature\b/i).slice(1)) {
    const link = card.match(/product-title[^>]*>\s*<a[^>]*href="([^"?#]+)"[^>]*>([^<]*)/i);
    const sku = card.match(/product-reference[^>]*>\s*(?:Ref:)?\s*([^<]+)/i);
    const url = link && absoluteUrl(link[1], 'https://www.ministryofhobby.com');
    if (!url || !sku || !sku[1].trim()) continue;
    const price = parseEuroAmount((card.match(/class="product-price"[^>]*content="([^"]+)"/i) || [])[1]);
    const regular = parseEuroAmount((card.match(/class="regular-price[^"]*"[^>]*>([^<]+)/i) || [])[1]);
    const hit = {
      productUrl: ownText(url),
      sku: ownText(sku[1].trim()),
      name: ownText(link[2].trim()),
      price,
      currency: 'EUR',
      // Un coche agotado sale en el listado sin el botón de añadir al carrito.
      inStock: /data-button-action="add-to-cart"/i.test(card),
    };
    if (regular != null && price != null && regular > price) hit.regularPrice = regular;
    hits.push(hit);
  }
  return hits;
}

async function listMinistryCatalog(fetchPage) {
  const products = [];
  const seen = new Set();
  for (const category of MINISTRY_CAR_CATEGORIES) {
    for (let page = 1; page <= MINISTRY_MAX_PAGES; page += 1) {
      const url = `https://www.ministryofhobby.com/es/${category}${page > 1 ? `?page=${page}` : ''}`;
      const raw = await fetchPage(url);
      if (!raw) break;
      const hits = ministryListingHits(raw);
      if (hits.length === 0 && page > 1) throw new Error('Listado Ministry of Hobby incompleto');
      for (const hit of hits) {
        if (seen.has(hit.productUrl)) continue;
        seen.add(hit.productUrl);
        products.push(hit);
      }
      if (!new RegExp(`[?&;]page=${page + 1}(?!\\d)`).test(raw)) break;
      if (page === MINISTRY_MAX_PAGES) throw new Error('Listado Ministry of Hobby incompleto');
    }
  }
  if (products.length === 0) throw new Error('Listado Ministry of Hobby vacío');
  return products;
}

const SLOT_CAR_UNION_CARS = 'https://www.slotcar-union.com/en/5-slot-cars';
const SLOT_CAR_UNION_MAX_PAGES = 120;
/** Crawl-delay de su robots.txt. */
const SLOT_CAR_UNION_DELAY_MS = 10000;

function slotCarUnionListingHits(html) {
  const hits = [];
  for (const card of String(html || '').split(/<article[^>]*\bmini_product_ctn\b/i).slice(1)) {
    const href = card.match(/href="(https:\/\/www\.slotcar-union\.com\/en\/[^"?#]+\.html)"/i);
    const sku = card.match(/ref_product_mini[^>]*>\s*(?:R[ée]f\s*:)?\s*([^<]+)/i);
    if (!href || !sku || !sku[1].trim()) continue;
    const name = card.match(/<h5>\s*([^<]*)/i);
    const status = card.match(/stock_message_mini_product[^>]*>\s*([^<]*)/i);
    const price = parseEuroAmount((card.match(/class="price"[^>]*>\s*([^<]+)/i) || [])[1]);
    const regular = parseEuroAmount((card.match(/class="regular-price"[\s\S]*?<span>([^<]+)/i) || [])[1]);
    // La URL acaba en el EAN. Hace falta en marcas que la tienda numera a su manera (Carrera, AFX).
    const ean = href[1].match(/-(\d{12,13})\.html$/);
    const hit = {
      productUrl: ownText(href[1]),
      sku: ownText(sku[1].trim()),
      gtin: ean ? ownText(ean[1]) : null,
      name: ownText(name ? name[1].trim() : ''),
      price,
      currency: 'EUR',
      inStock: /^in stock/i.test(status ? status[1] : ''),
    };
    if (regular != null && price != null && regular > price) hit.regularPrice = regular;
    hits.push(hit);
  }
  return hits;
}

/** La tienda ordena primero lo que tiene en stock: se deja de leer en la primera página sin nada. */
async function listSlotCarUnionStock(fetchPage, {
  delayMs = SLOT_CAR_UNION_DELAY_MS,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
} = {}) {
  const products = [];
  const seen = new Set();
  for (let page = 1; page <= SLOT_CAR_UNION_MAX_PAGES; page += 1) {
    if (page > 1 && delayMs > 0) await sleep(delayMs);
    const raw = await fetchPage(page > 1 ? `${SLOT_CAR_UNION_CARS}?page=${page}` : SLOT_CAR_UNION_CARS);
    const hits = slotCarUnionListingHits(raw);
    if (hits.length === 0) {
      throw new Error(page === 1 ? 'Listado Slot Car Union vacío' : 'Listado Slot Car Union incompleto');
    }
    for (const hit of hits) {
      if (seen.has(hit.productUrl)) continue;
      seen.add(hit.productUrl);
      products.push(hit);
    }
    const last = !new RegExp(`[?&;]page=${page + 1}(?!\\d)`).test(raw);
    if (last || !hits.some((hit) => hit.inStock)) {
      if (!products.some((hit) => hit.inStock)) throw new Error('Listado Slot Car Union sin stock');
      return products;
    }
  }
  throw new Error('Listado Slot Car Union incompleto');
}

const ALOY_CARS = 'https://www.aloyshop.com/es/18-Coches-slot';
const ALOY_MAX_PAGES = 60;

/**
 * Coches que vende Aloyshop, sin stock: el listado enseña el botón de compra también en los
 * agotados, así que el stock y el precio solo salen de cada ficha.
 */
async function listAloyReferences(fetchPage) {
  const products = [];
  const seen = new Set();
  for (let page = 1; page <= ALOY_MAX_PAGES; page += 1) {
    const raw = await fetchPage(page > 1 ? `${ALOY_CARS}?p=${page}` : ALOY_CARS);
    const cards = String(raw || '').split('<li class="ajax_block_product').slice(1);
    if (cards.length === 0) {
      throw new Error(page === 1 ? 'Listado Aloyshop vacío' : 'Listado Aloyshop incompleto');
    }
    for (const card of cards) {
      const href = card.match(/href="(https:\/\/www\.aloyshop\.com\/es\/[^"?]+\.html)/i);
      const sku = card.match(/itemprop="reference"[^>]*>\s*([^<]+)/i);
      if (!href || !sku || !sku[1].trim() || seen.has(href[1])) continue;
      if (/\/descatalogados\//i.test(href[1])) continue;
      const url = ownText(href[1]);
      seen.add(url);
      const name = card.match(/class="product-name"[^>]*title="([^"]*)"/i);
      products.push({ productUrl: url, sku: ownText(sku[1].trim()), name: ownText(name ? name[1].trim() : '') });
    }
    if (!new RegExp(`[?&;]p=${page + 1}(?!\\d)`).test(raw)) return products;
  }
  throw new Error('Listado Aloyshop incompleto');
}

function listedOrLinked(html, origin, query) {
  const fromList = itemListUrls(html, origin);
  if (fromList.length > 0) return fromList;
  const coded = anchorsWithCode(html, origin, query);
  if (coded.length > 0) return coded;
  const start = html.search(/id="js-product-list"/i);
  if (start < 0) return [];
  const urls = [];
  const seen = new Set();
  for (const anchor of productAnchors(html.slice(start, start + 40000), origin)) {
    if (seen.has(anchor.url)) continue;
    seen.add(anchor.url);
    urls.push(anchor.url);
  }
  return urls;
}

function wooPrice(raw, minorUnit) {
  const amount = Number(raw);
  if (!Number.isFinite(amount) || amount < 0) return null;
  const minor = Number.isFinite(Number(minorUnit)) ? Number(minorUnit) : 2;
  return Math.round((amount / (10 ** minor)) * 100) / 100;
}

async function wooStoreLookup(origin, fetchPage, query) {
  const raw = await fetchPage(`${origin}/wp-json/wc/store/v1/products?search=${encodeURIComponent(query)}`);
  if (!raw) return null;
  let rows;
  try {
    rows = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(rows)) return null;
  const row = rows.find((item) => {
    const hit = wooProductHit(item);
    return hit && sameSku(hit.sku, query) && !isSpareProduct(hit);
  });
  return row ? wooProductHit(row) : null;
}

const WOO_PAGE_SIZE = 100;
const WOO_MAX_PAGES = 50;

function wooProductHit(row) {
  if (!row || typeof row.permalink !== 'string') return null;
  const prices = row.prices || {};
  const categories = Array.isArray(row.categories) ? row.categories : [];
  return {
    sku: row.sku || '',
    productUrl: row.permalink,
    price: wooPrice(prices.price, prices.currency_minor_unit),
    regularPrice: wooPrice(prices.regular_price, prices.currency_minor_unit),
    currency: prices.currency_code || 'EUR',
    inStock: Boolean(row.is_in_stock),
    name: row.name || '',
    categorySlugs: categories.map((cat) => cat && (cat.slug || cat.name)).filter(Boolean),
  };
}

/**
 * Listado completo de la Store API. No filtra on_sale.
 * El catálogo visible a veces oculta agotados (Speed Slot): por eso se pide
 * también outofstock y onbackorder. El stock sale de is_in_stock y el
 * precio tachado de regular_price.
 * category acota la tienda (coches: 22 en Model Hobby Red, 344 en Speed Slot).
 * categories repite el listado en cada id (GDXSlot: 15 con urna y 88 sin urna).
 */
const WOO_STOCK_PASSES = [null, 'outofstock', 'onbackorder'];

function wooCategoryIds({ category, categories } = {}) {
  if (Array.isArray(categories) && categories.length) return categories;
  return [category || null];
}

async function listWooCatalog(origin, fetchPage, options = {}) {
  const productHit = options.productHit || wooProductHit;
  const products = [];
  const seen = new Set();
  for (const categoryId of wooCategoryIds(options)) {
    for (const stockStatus of WOO_STOCK_PASSES) {
      for (let page = 1; page <= WOO_MAX_PAGES; page += 1) {
        const params = new URLSearchParams({
          per_page: String(WOO_PAGE_SIZE),
          page: String(page),
          orderby: 'date',
          order: 'desc',
        });
        if (categoryId) params.set('category', String(categoryId));
        if (stockStatus) params.set('stock_status', stockStatus);
        const raw = await fetchPage(`${origin}/wp-json/wc/store/v1/products?${params}`);
        if (!raw) throw new Error('Listado WooCommerce vacío');
        let rows;
        try {
          rows = JSON.parse(raw);
        } catch {
          throw new Error('Listado WooCommerce no es JSON');
        }
        if (!Array.isArray(rows)) throw new Error('Listado WooCommerce no es una lista');
        for (const row of rows) {
          const hit = productHit(row);
          if (!hit || seen.has(hit.productUrl)) continue;
          seen.add(hit.productUrl);
          products.push(hit);
        }
        if (rows.length < WOO_PAGE_SIZE) break;
        if (page === WOO_MAX_PAGES) throw new Error('Listado WooCommerce incompleto');
      }
    }
  }
  return products;
}

function gdxPlain(html) {
  return String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** GDXSlot deja el SKU vacío. La referencia va como «REF:» o al final de una ficha corta. */
function gdxReferenceCode(raw) {
  const code = normalizeCode(raw);
  if (code.length < 4 || !/[A-Z]/.test(code) || !/\d{2,}/.test(code)) return '';
  return ownText(code);
}

function gdxLabeledReference(html) {
  const match = gdxPlain(html).match(/\bREF(?:ERENCIA)?\s*[:.\-]\s*([A-Z0-9][A-Z0-9.\-]*)(?:\s+([0-9]{1,4}))?/i);
  if (!match) return '';
  if (/\d/.test(match[1])) return match[1];
  return match[2] ? `${match[1]}${match[2]}` : '';
}

function gdxTrailingReference(html) {
  const text = gdxPlain(html);
  if (!text || text.length > 180) return '';
  return String(text.split(' ').pop() || '').replace(/[.,;:]+$/g, '');
}

function gdxSkuFromRow(row) {
  const labeled = gdxLabeledReference(row && row.description) || gdxLabeledReference(row && row.short_description);
  const trailing = gdxTrailingReference(row && row.description) || gdxTrailingReference(row && row.short_description);
  return gdxReferenceCode(row && row.sku) || gdxReferenceCode(labeled) || gdxReferenceCode(trailing);
}

function gdxProductHit(row) {
  const hit = wooProductHit(row);
  if (!hit) return null;
  return {
    ...hit,
    sku: gdxSkuFromRow(row),
    name: ownText(hit.name),
    productUrl: ownText(hit.productUrl),
    categorySlugs: ['coches'],
  };
}

async function gdxLookup(fetchPage, query) {
  const raw = await fetchPage(`https://gdxslot.com/wp-json/wc/store/v1/products?search=${encodeURIComponent(query)}`);
  if (!raw) return null;
  let rows;
  try {
    rows = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(rows)) return null;
  const row = rows.find((item) => {
    const hit = gdxProductHit(item);
    return hit && sameSku(hit.sku, query) && !isSpareProduct(hit);
  });
  return row ? gdxProductHit(row) : null;
}

function parseJoaquiProduct(html, pageUrl) {
  const ld = parseJsonLdProduct(html, pageUrl);
  const price = String(html || '').match(/text-precio[^>]*>([^<]+)/i);
  const ref = String(html || '').match(/<span class="key[^"]*"[^>]*>\s*Ref\s*<\/span>\s*<span class="value">([^<]+)/i);
  const units = String(html || '').match(/(\d+)\s+Unidades en stock/i);
  const soldOut = Boolean(units && Number(units[1]) === 0);
  const addable = /add2cart/i.test(html || '');
  return {
    productUrl: String(pageUrl || '').split('?')[0],
    price: parseEuroAmount(price && price[1]) ?? (ld && ld.price),
    currency: 'EUR',
    inStock: addable ? !soldOut : Boolean(ld && ld.inStock),
    sku: (ref && ref[1].trim()) || (ld && ld.sku) || null,
    gtin: (ld && ld.gtin) || null,
  };
}

function joaquiCandidates(html, query) {
  const urls = [];
  for (const card of String(html || '').split('product-card').slice(1)) {
    if (!textHasCode(card, query)) continue;
    const href = card.match(/href="(https:\/\/www\.joaquimoslot\.com\/[^"?#]+)/i);
    if (href) urls.push(href[1]);
  }
  return [...new Set(urls)];
}

function parseCricProduct(html, pageUrl) {
  const source = String(html || '');
  const ld = parseJsonLdProduct(source, pageUrl);
  const legacyPrice = source.match(/itemprop="price"\s+content="([0-9.]+)"/i);
  const legacyAvail = source.match(/itemprop="availability"\s+content="([^"]+)"/i);
  const shown = source.match(/class="crk-price[^"]*"[^>]*>\s*([^<]+)/i);
  if (!ld && !legacyPrice && !legacyAvail && !shown) return null;
  const price = (ld && ld.price != null)
    ? ld.price
    : parseEuroAmount(shown && shown[1]) ?? parseEuroAmount(legacyPrice && legacyPrice[1]);
  const was = source.match(/class="[^"]*\bcrk-price-was\b[^"]*"[^>]*>\s*([^<]+)/i);
  const regular = parseEuroAmount(was && was[1]);
  const hit = {
    productUrl: (ld && ld.productUrl) || pageUrl,
    price,
    currency: (ld && ld.currency) || 'EUR',
    inStock: ld ? ld.inStock : /schema\.org\/(?:InStock|LimitedAvailability)/i.test(legacyAvail ? legacyAvail[1] : ''),
    sku: (ld && ld.sku) || null,
    gtin: (ld && ld.gtin) || null,
    name: (ld && ld.name) || null,
  };
  if (regular != null && price != null && regular > price) hit.regularPrice = regular;
  return hit;
}

/** Criccrac guarda SC-6350R y TOP-7301. El catálogo suele llevar SC6350R y TOP7301, y el filtro es literal. */
function criccracAttempts(query) {
  const attempts = [];
  const add = (value) => {
    const text = String(value || '').trim();
    if (text.length < 4) return;
    if (attempts.some((item) => item.toUpperCase() === text.toUpperCase())) return;
    attempts.push(text);
  };
  add(query);
  const split = normalizeCode(query).match(/^([A-Z]{2,4})(\d.+)$/);
  if (split) add(`${split[1]}-${split[2]}`);
  return attempts;
}

function criccracCard(chunk) {
  const end = chunk.indexOf('</article>');
  const body = end > 0 ? chunk.slice(0, end) : chunk;
  const href = body.match(/href="(https:\/\/www\.criccrac\.com\/p\/[^"#]+)"/i);
  const ref = body.match(/crk-cat-card-ref">\s*([^<]+)/i);
  if (!href || !ref || !ref[1].trim()) return null;
  const priceText = body.match(/crk-card-price[^>]*>\s*([^<]+)/i);
  const was = body.match(/class="[^"]*\bcrk-price-was\b[^"]*"[^>]*>\s*([^<]+)/i);
  const name = body.match(/crk-card-name[^>]*>([^<]+)/i);
  const label = (body.match(/crk-sema-pill[^>]*>([^<]+)/i) || [])[1] || '';
  const price = parseEuroAmount(priceText && priceText[1]);
  const regular = parseEuroAmount(was && was[1]);
  const hit = {
    productUrl: ownText(href[1]),
    sku: ownText(ref[1].trim()),
    name: ownText(name ? name[1].trim() : ''),
    price,
    currency: 'EUR',
    inStock: /crk-cart-btn/i.test(body) && !/sin stock|agotad/i.test(label),
    categorySlugs: ['coches'],
  };
  const brand = body.match(/<img[^>]*alt="([^"]+)"[^>]*class="[^"]*\bcrk-cat-card-logo\b/i);
  if (brand) hit.brand = ownText(brand[1].trim());
  if (regular != null && price != null && regular > price) hit.regularPrice = regular;
  return hit;
}

function criccracCards(html) {
  return String(html || '').split('<article').slice(1).map(criccracCard).filter(Boolean);
}

const CRICCRAC_CARS = 'https://www.criccrac.com/categoria/112-coches';
/** El mayor tamaño que ofrece la tienda. Con uno desconocido vuelve a 24. */
const CRICCRAC_PAGE_SIZE = 48;
const CRICCRAC_MAX_PAGES = 100;

/** Coches con el filtro «Solo en stock» de la tienda: unas 27 páginas en vez de 85. */
async function listCriccracStock(fetchPage) {
  const products = [];
  const seen = new Set();
  for (let page = 1; page <= CRICCRAC_MAX_PAGES; page += 1) {
    const params = new URLSearchParams({ stock: '1', pp: String(CRICCRAC_PAGE_SIZE) });
    if (page > 1) params.set('page', String(page));
    const raw = await fetchPage(`${CRICCRAC_CARS}?${params}`);
    const hits = criccracCards(raw);
    if (hits.length === 0) {
      throw new Error(page === 1 ? 'Listado Cric Crac vacío' : 'Listado Cric Crac incompleto');
    }
    for (const hit of hits) {
      if (seen.has(hit.productUrl)) continue;
      seen.add(hit.productUrl);
      products.push(hit);
    }
    if (!/rel="next"/i.test(raw)) return products;
  }
  throw new Error('Listado Cric Crac incompleto');
}

async function criccracLookup(query, fetchPage = fetchShopPage) {
  for (const attempt of criccracAttempts(query)) {
    const html = await fetchPage(`https://www.criccrac.com/buscar?q=${encodeURIComponent(attempt)}`);
    if (!html) continue;
    const row = criccracCards(html).find((item) => sameSku(item.sku, query) && !isSpareProduct(item));
    if (row) return row;
  }
  return null;
}

const HTYC_SEARCH = 'https://eu-fra4-storefront-api.ecwid.com/storefront/api/v1/32502256/catalog/search';

function htycProductHit(row) {
  const raw = row && row.seo && row.seo.jsonLD;
  if (!raw) return null;
  const parsed = parseJsonLdProduct(
    `<script type="application/ld+json">${raw}</script>`,
    'https://www.htyc-slotshop.es/',
  );
  if (!parsed || !parsed.sku) return null;
  const slug = row.slugs && row.slugs.forRouteWithId;
  const id = row.identifier && row.identifier.productId;
  if (slug && id) parsed.productUrl = `https://www.htyc-slotshop.es/buscador/${slug}-p${id}`;
  return parsed;
}

async function htycPage(offset, fetchImpl) {
  const res = await fetchImpl(HTYC_SEARCH, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
      origin: 'https://www.htyc-slotshop.es',
      referer: 'https://www.htyc-slotshop.es/',
    },
    body: JSON.stringify({ pagination: { limit: 100, offset } }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  return Array.isArray(json.products) ? json.products : [];
}

async function listHtycProducts(fetchImpl = fetch) {
  const products = [];
  for (let offset = 0; offset < 1000; offset += 100) {
    const rows = await htycPage(offset, fetchImpl);
    for (const row of rows) {
      const hit = htycProductHit(row);
      if (hit) products.push(hit);
    }
    if (rows.length < 100) break;
  }
  return products;
}

function parseSlotmaniaProduct(html, pageUrl) {
  const hit = parseJsonLdProduct(html, pageUrl);
  if (!hit) return null;
  const regular = String(html || '').match(/regular-price[^>]*>([^<]+)/i);
  const regularPrice = parseEuroAmount(regular && regular[1]);
  if (regularPrice != null && hit.price != null && regularPrice > hit.price) {
    hit.regularPrice = regularPrice;
  }
  const availability = String(html || '').match(/class="([^"]*\bjs-product-availability\b[^"]*)"/i);
  if (availability) {
    if (/product-unavailable|out-of-stock/i.test(availability[1])) hit.inStock = false;
    else if (/\bproduct-available\b/i.test(availability[1])) hit.inStock = true;
  }
  return hit;
}

function parseAloyProduct(html, pageUrl) {
  const sku = String(html || '').match(/itemprop="sku"[^>]*>\s*([^<]+)/i);
  if (!sku || !sku[1].trim()) return null;
  const price = String(html || '').match(/id="our_price_display"[^>]*>\s*([^<]+)/i);
  const oldPrice = String(html || '').match(/id="old_price_display"[^>]*>\s*([^<]+)/i);
  const availability = String(html || '').match(/itemprop="availability"\s+href="([^"]+)"/i);
  const availabilityText = String(html || '').match(/id="availability_value"[^>]*>([^<]+)/i);
  const text = (availabilityText ? availabilityText[1] : '').replace(/&aacute;/gi, 'á');
  const soldOut = /no est[aá] en stock|agotado|fuera de stock/i.test(text);
  const onSale = /schema\.org\/(?:InStock|LimitedAvailability)/i.test(availability ? availability[1] : '')
    || (/en stock/i.test(text) && !soldOut);
  const current = parseEuroAmount(price && price[1]);
  const regular = parseEuroAmount(oldPrice && oldPrice[1]);
  const hit = {
    productUrl: String(pageUrl || '').split('?')[0],
    price: current,
    currency: 'EUR',
    inStock: onSale && !soldOut,
    sku: sku[1].trim(),
    gtin: null,
  };
  if (regular != null && current != null && regular > current) hit.regularPrice = regular;
  return hit;
}

function aloyCandidates(html, query) {
  const source = String(html || '');
  const start = source.search(/class="product_list/i);
  if (start < 0) return [];
  const end = source.indexOf('</ul>', start);
  const list = source.slice(start, end > start ? end : undefined);
  const urls = [];
  for (const card of list.split('<li class="ajax_block_product').slice(1)) {
    const reference = card.match(/itemprop="reference"[^>]*>\s*([^<]+)/i);
    if (!reference || !textHasCode(reference[1], query)) continue;
    const href = card.match(/href="(https:\/\/www\.aloyshop\.com\/es\/[^"?]+\.html)/i);
    if (!href || /\/descatalogados\//i.test(href[1])) continue;
    urls.push(href[1]);
  }
  return [...new Set(urls)];
}

function slotmaniaCandidates(html, query) {
  const urls = [];
  for (const card of String(html || '').split('product-miniature').slice(1)) {
    if (!textHasCode(card, query)) continue;
    const href = card.match(/href="(https:\/\/slotmania\.es\/es\/[^"?#]+\.html)"/i);
    if (href) urls.push(href[1]);
  }
  return [...new Set(urls)];
}

const SLOTMANIA_CARS = 'https://slotmania.es/es/168-coches';
const SLOTMANIA_MAX_PAGES = 40;

function slotmaniaListingHits(html) {
  const hits = [];
  for (const card of String(html || '').split(/<article[^>]*\bproduct-miniature\b/i).slice(1)) {
    const href = card.match(/href="(https:\/\/slotmania\.es\/es\/[^"?#]+\.html)"/i);
    const sku = card.match(/product-reference[^>]*>\s*([^<]+)/i);
    const price = card.match(/class="product-price"[^>]*content="([^"]+)"/i);
    const name = card.match(/product-title[\s\S]*?<a[^>]*>([^<]+)/i);
    if (!href || !sku || !sku[1].trim()) continue;
    const unavailable = /product-unavailable/i.test(card);
    const available = /product-available/i.test(card);
    hits.push({
      productUrl: ownText(href[1]),
      sku: ownText(sku[1].trim()),
      name: ownText(name ? name[1].trim() : ''),
      price: parseEuroAmount(price && price[1]),
      currency: 'EUR',
      inStock: available && !unavailable,
      categorySlugs: ['coches'],
    });
  }
  return hits;
}

function slotmaniaHasNext(html, page) {
  return new RegExp(`[?&]page=${page + 1}(?:&|"|')`).test(String(html || ''));
}

/**
 * A partir de COCHES en el menú lateral. El padre no enseña los coches
 * guardados solo en una subcategoría (marca, GT, kit, 1/43).
 */
function slotmaniaCarCategories(html) {
  const urls = [SLOTMANIA_CARS];
  const seen = new Set(urls);
  const source = String(html || '');
  const marker = source.lastIndexOf('/168-coches');
  const slice = marker >= 0 ? source.slice(marker) : '';
  for (const match of slice.matchAll(/href="(https:\/\/slotmania\.es\/es\/\d+-[^"?#]+)"/g)) {
    const url = ownText(match[1]);
    if (url.endsWith('/168-coches') || seen.has(url)) continue;
    if (/recambios|accesorios|chasis|neumaticos|circuitos|tornilleria|trencillas|llantas|pinones|coronas|mandos|herramientas|pinturas|pistas|mercadillo|ofertas|motores|cojinetes|correas|ejes|calcomanias|cuentavueltas|separadores|soportes|suspensiones|tuercas|arandelas|cables/i.test(url)) {
      break;
    }
    seen.add(url);
    urls.push(url);
  }
  return urls;
}

async function appendSlotmaniaCategory(fetchPage, products, seen, categoryUrl, firstHtml) {
  for (let page = 1; page <= SLOTMANIA_MAX_PAGES; page += 1) {
    const raw = page === 1 && firstHtml && categoryUrl === SLOTMANIA_CARS
      ? firstHtml
      : await fetchPage(page === 1 ? categoryUrl : `${categoryUrl}?page=${page}`);
    if (!raw) {
      if (categoryUrl === SLOTMANIA_CARS && page === 1) throw new Error('Listado Slotmania vacío');
      return;
    }
    const hits = slotmaniaListingHits(raw);
    if (hits.length === 0) return;
    let added = 0;
    for (const hit of hits) {
      if (seen.has(hit.productUrl)) continue;
      seen.add(hit.productUrl);
      products.push(hit);
      added += 1;
    }
    if (!slotmaniaHasNext(raw, page) || added === 0) return;
    if (page === SLOTMANIA_MAX_PAGES) throw new Error('Listado Slotmania incompleto');
  }
}

/** Categorías de coches. La miniatura trae referencia, precio y stock. */
async function listSlotmaniaCatalog(fetchPage) {
  const first = await fetchPage(SLOTMANIA_CARS);
  if (!first) throw new Error('Listado Slotmania vacío');
  const products = [];
  const seen = new Set();
  for (const categoryUrl of slotmaniaCarCategories(first)) {
    await appendSlotmaniaCategory(
      fetchPage,
      products,
      seen,
      categoryUrl,
      categoryUrl === SLOTMANIA_CARS ? first : null,
    );
  }
  if (products.length === 0) throw new Error('Listado Slotmania vacío');
  return products;
}

const SHOPIFY_PAGE_SIZE = 250;
const SHOPIFY_MAX_PAGES = 20;

function shopifyAmount(raw, { cents = false } = {}) {
  if (raw == null || raw === '') return null;
  if (cents) {
    const amount = Number(raw);
    if (!Number.isFinite(amount) || amount <= 0) return null;
    return Math.round(amount) / 100;
  }
  const amount = parseEuroAmount(raw);
  if (amount == null || amount <= 0) return null;
  return amount;
}

function shopifyVariantHit(product, variant, origin, { cents = false, variants = 1 } = {}) {
  const sku = String(variant && variant.sku || '').trim();
  if (!product || !product.handle || !sku) return null;
  const price = shopifyAmount(variant.price, { cents });
  const regular = shopifyAmount(variant.compare_at_price, { cents });
  const variantQuery = variants > 1 && variant.id ? `?variant=${variant.id}` : '';
  const hit = {
    sku,
    name: product.title || product.name || '',
    productUrl: `${origin}/products/${product.handle}${variantQuery}`,
    price,
    currency: 'EUR',
    inStock: Boolean(variant.available),
    categorySlugs: ['coches'],
  };
  if (regular != null && price != null && regular > price) hit.regularPrice = regular;
  return hit;
}

function shopifyCatalogHits(product, origin) {
  const variants = Array.isArray(product && product.variants) ? product.variants : [];
  return variants
    .map((variant) => shopifyVariantHit(product, variant, origin, { variants: variants.length }))
    .filter(Boolean);
}

/** products/{handle}.js guarda el precio en céntimos. products.json, en euros. */
function shopifyJsHits(product, origin) {
  const variants = Array.isArray(product && product.variants) ? product.variants : [];
  return variants
    .map((variant) => shopifyVariantHit(product, variant, origin, { cents: true, variants: variants.length }))
    .filter(Boolean);
}

function parseShopifyProduct(html, pageUrl) {
  const track = String(html || '').match(/track\("Viewed Product",(\{[\s\S]*?\})\s*,/);
  if (!track) return null;
  let data;
  try {
    data = JSON.parse(track[1]);
  } catch {
    return null;
  }
  if (!data || !data.sku) return null;
  const handle = String(pageUrl || '').match(/\/products\/([^/?#]+)/);
  return {
    productUrl: String(pageUrl || '').split('?')[0],
    sku: data.sku,
    name: data.name || '',
    price: shopifyAmount(data.price),
    currency: data.currency || 'EUR',
    inStock: Boolean(data.available),
    categorySlugs: ['coches'],
    handle: handle && handle[1],
  };
}

/**
 * `country` fija el país: si la tienda vende a varios, sin él da el precio y la moneda del
 * lugar desde el que se lee, y el listado no dice cuál es.
 * Colección pública de Shopify. Sin clave: /collections/{handle}/products.json.
 * Click Slot guarda los coches en `coches` (rally, GT y F1 incluidos).
 */
async function listShopifyCollection(origin, handle, fetchPage, { country = null } = {}) {
  const products = [];
  const seen = new Set();
  for (let page = 1; page <= SHOPIFY_MAX_PAGES; page += 1) {
    const raw = await fetchPage(`${origin}/collections/${handle}/products.json?limit=${SHOPIFY_PAGE_SIZE}&page=${page}${country ? `&country=${country}` : ''}`);
    if (!raw) throw new Error('Listado Shopify vacío');
    let json;
    try {
      json = JSON.parse(raw);
    } catch {
      throw new Error('Listado Shopify no es JSON');
    }
    const rows = json && json.products;
    if (!Array.isArray(rows)) throw new Error('Listado Shopify no es una lista');
    for (const row of rows) {
      for (const hit of shopifyCatalogHits(row, origin)) {
        const key = `${hit.sku}\n${hit.productUrl}`;
        if (seen.has(key)) continue;
        seen.add(key);
        products.push(hit);
      }
    }
    if (rows.length < SHOPIFY_PAGE_SIZE) return products;
    if (page === SHOPIFY_MAX_PAGES) throw new Error('Listado Shopify incompleto');
  }
  return products;
}

async function shopifyLookup(origin, fetchPage, query) {
  const params = new URLSearchParams({
    q: query,
    'resources[type]': 'product',
    'resources[limit]': '8',
    'resources[options][fields]': 'title,variants.sku,tag',
  });
  const raw = await fetchPage(`${origin}/search/suggest.json?${params}`);
  if (!raw) return null;
  let json;
  try {
    json = JSON.parse(raw);
  } catch {
    return null;
  }
  const rows = json && json.resources && json.resources.results && json.resources.results.products;
  if (!Array.isArray(rows)) return null;
  for (const row of rows) {
    if (!row || !row.handle) continue;
    const detailRaw = await fetchPage(`${origin}/products/${row.handle}.js`);
    if (!detailRaw) continue;
    let detail;
    try {
      detail = JSON.parse(detailRaw);
    } catch {
      continue;
    }
    const hit = shopifyJsHits(detail, origin).find((item) => sameSku(item.sku, query) && !isSpareProduct(item));
    if (hit) return hit;
  }
  return null;
}

async function htycLookup(query, fetchImpl = fetch) {
  const products = await listHtycProducts(fetchImpl);
  return products.find((hit) => sameSku(hit.sku, query) && !isSpareProduct(hit)) || null;
}

const COCHESLOT_CARS = 'https://www.cocheslot.net/7919-vehiculos';
const COCHESLOT_MAX_PAGES = 400;

function cocheslotText(value) {
  return String(value || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/\s+/g, ' ')
    .trim();
}

/** La referencia de PrestaShop es el id interno. El código de catálogo va en el título: REFSICA54A, REF.H4301. */
function cocheslotReference(value) {
  const match = cocheslotText(value).match(/\bREF[.\-]?\s*([A-Z]{0,6}\d[A-Z0-9]{2,})\b/i);
  return match ? match[1] : '';
}

function cocheslotPathSlug(url) {
  try {
    const parts = new URL(url).pathname.split('/').filter(Boolean);
    const last = parts[parts.length - 1] || '';
    if (parts.length >= 2 && /^\d+-/.test(last)) {
      return decodeURIComponent(parts[parts.length - 2]).toLowerCase();
    }
  } catch {
    /* una URL rara no aporta categoría */
  }
  return '';
}

function cocheslotCardInStock(card) {
  if (/product-unavailable/i.test(card)) return false;
  for (const badge of String(card).matchAll(/<span\b([^>]*)>([\s\S]*?)<\/span>/gi)) {
    if (!/class="[^"]*\bbadge\b/i.test(badge[1]) || /\bd-none\b/i.test(badge[1])) continue;
    if (/agotado|sin stock|fuera de stock|no disponible/i.test(badge[2])) return false;
  }
  return true;
}

/**
 * Coches de /7919-vehiculos. El padre también enseña recambios; la categoría
 * de la miniatura y el primer tramo de la URL los descartan después.
 */
function cocheslotListingHits(html) {
  const hits = [];
  for (const card of String(html || '').split(/<article[^>]*\bproduct-miniature\b/i).slice(1)) {
    const href = card.match(/href="(https:\/\/www\.cocheslot\.net\/[^"?#]+\.html)"/i);
    if (!href) continue;
    const name = cocheslotText((card.match(/product-title[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/i) || [])[1]);
    const sku = cocheslotReference(name) || cocheslotReference(decodeURIComponent(href[1]));
    if (!sku) continue;
    const categoryName = cocheslotText((card.match(/product-category-name[^>]*>([^<]+)/i) || [])[1]);
    const pathSlug = cocheslotPathSlug(href[1]);
    const categorySlugs = [];
    if (pathSlug) categorySlugs.push(pathSlug);
    if (categoryName) categorySlugs.push(categoryName.toLowerCase());
    const price = parseEuroAmount((card.match(/class="product-price"[^>]*content="([^"]+)"/i) || [])[1]);
    const regular = parseEuroAmount((card.match(/class="regular-price[^"]*"[^>]*>([^<]+)/i) || [])[1]);
    const hit = {
      productUrl: ownText(href[1]),
      sku: ownText(sku),
      name: ownText(name),
      price,
      currency: 'EUR',
      inStock: cocheslotCardInStock(card),
      categorySlugs: categorySlugs.map((slug) => ownText(slug)),
    };
    if (regular != null && price != null && regular > price) hit.regularPrice = regular;
    hits.push(hit);
  }
  return hits;
}

function cocheslotHasNext(html, page) {
  return new RegExp(`[?&]page=${page + 1}(?:&|"|')`).test(String(html || ''));
}

function cocheslotArticleCount(html) {
  return (String(html || '').match(/<article[^>]*\bproduct-miniature\b/gi) || []).length;
}

/** Listado de vehículos. Una página a medias no se da por buena: faltan coches y se marcarían agotados. */
async function listCocheslotCatalog(fetchPage) {
  const products = [];
  const seen = new Set();
  for (let page = 1; page <= COCHESLOT_MAX_PAGES; page += 1) {
    const url = page === 1 ? COCHESLOT_CARS : `${COCHESLOT_CARS}?page=${page}`;
    const raw = await fetchPage(url);
    if (!raw || cocheslotArticleCount(raw) === 0) {
      throw new Error(page === 1 ? 'Listado Cocheslot vacío' : 'Listado Cocheslot incompleto');
    }
    for (const hit of cocheslotListingHits(raw)) {
      if (seen.has(hit.productUrl)) continue;
      seen.add(hit.productUrl);
      products.push(hit);
    }
    if (!cocheslotHasNext(raw, page)) {
      if (products.length === 0) throw new Error('Listado Cocheslot vacío');
      return products;
    }
    if (page === COCHESLOT_MAX_PAGES) throw new Error('Listado Cocheslot incompleto');
  }
  return products;
}

function cocheslotCandidates(html, query) {
  const urls = [];
  for (const hit of cocheslotListingHits(html)) {
    if (sameSku(hit.sku, query)) urls.push(hit.productUrl);
  }
  return [...new Set(urls)];
}

function parseCocheslotProduct(html, pageUrl) {
  const source = String(html || '');
  const h1 = source.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
  const sku = cocheslotReference(h1 ? h1[1] : '') || cocheslotReference(pageUrl);
  if (!sku) return null;
  const block = source.match(/class="product-prices js-product-prices"[\s\S]{0,1800}/i);
  const scope = block ? block[0] : '';
  const price = parseEuroAmount((scope.match(/class="product-price[^"]*"[^>]*content="([^"]+)"/i) || [])[1]);
  const regular = parseEuroAmount((scope.match(/class="regular-price[^"]*"[^>]*>([^<]+)/i) || [])[1]);
  const availability = scope.match(/class="([^"]*\bjs-product-availability\b[^"]*)"/i);
  const pathSlug = cocheslotPathSlug(String(pageUrl || '').split('?')[0]);
  const hit = {
    productUrl: String(pageUrl || '').split('?')[0],
    sku,
    name: cocheslotText(h1 ? h1[1] : ''),
    price,
    currency: 'EUR',
    inStock: !(availability && /product-unavailable|out-of-stock/i.test(availability[1])),
    categorySlugs: pathSlug ? [pathSlug] : [],
  };
  if (regular != null && price != null && regular > price) hit.regularPrice = regular;
  return hit;
}

const ROCAFORT = 'https://rocafort.com';
/** Sección «Slot». Trae también circuitos y pistas, que se descartan por su categoría. */
const ROCAFORT_SLOT = 35;
const ROCAFORT_VAT = 1.21;

/**
 * Rocafort antepone la marca a la referencia (CARRERA-27846, SCALEXTRIC-U10453S300) y a las de
 * Carrera les quita el 200 inicial, que el catálogo sí guarda: 20027846.
 */
function rocafortReference(sku) {
  const [, brand, code] = String(sku || '').trim().match(/^([A-Z]+)-(.+)$/i) || [];
  if (!code) return String(sku || '').trim();
  return /^carrera$/i.test(brand) && /^\d{5}$/.test(code) ? `200${code}` : code;
}

/** Precio que paga el cliente, leído en la ficha de la web. */
function rocafortPrices(html) {
  const [, block = ''] = String(html || '').match(/class="price"[^>]*>([\s\S]*?)(?:<\/p>|<a\b|$)/i) || [];
  const amount = (part) => parseEuroAmount((part.match(/<bdi>\s*([^<]+)/i) || [])[1]);
  const [, sale] = block.match(/<ins\b[^>]*>([\s\S]*?)<\/ins>/i) || [];
  if (!sale) return { price: amount(block) };
  const price = amount(sale);
  const regular = amount((block.match(/<del\b[^>]*>([\s\S]*?)<\/del>/i) || [])[1] || '');
  return regular != null && price != null && regular > price ? { price, regularPrice: regular } : { price };
}

/**
 * La Store API de Rocafort da los precios sin IVA y redondeados al céntimo, así que al sumarlo
 * puede sobrar o faltar uno (49,55 € da 59,96 € y la tienda cobra 59,95 €). Casi todos sus
 * precios acaban en 5: si el vecino en 5 da ese mismo importe sin IVA, es el bueno.
 */
function rocafortWithVat(net) {
  if (net == null) return null;
  const netCents = Math.round(net * 100);
  const gross = Math.round(netCents * ROCAFORT_VAT);
  const inFive = [gross - 1, gross + 1]
    .find((cents) => cents % 10 === 5 && Math.round(cents / ROCAFORT_VAT) === netCents);
  return (inFive ?? gross) / 100;
}

function rocafortProductHit(row) {
  const hit = wooProductHit(row);
  return hit && { ...hit, sku: rocafortReference(hit.sku) };
}

/**
 * Listado por la API, con el IVA sumado aquí. Antes se compara un coche con su ficha: si la
 * tienda pasa a dar los precios con IVA, no se suma dos veces, y si no cuadra no se guarda nada.
 */
async function listRocafortCatalog(fetchPage) {
  const products = await listWooCatalog(ROCAFORT, fetchPage, {
    category: ROCAFORT_SLOT,
    productHit: rocafortProductHit,
  });
  const sample = products.find((hit) => hit.inStock && hit.price > 0);
  if (!sample) throw new Error('Listado Rocafort sin stock');
  const page = parseRocafortProduct(await fetchPage(sample.productUrl), sample.productUrl);
  const shown = page && page.price;
  if (shown === sample.price) return products;
  if (shown == null || Math.abs(shown - rocafortWithVat(sample.price)) > 0.011) {
    throw new Error(`El precio de Rocafort no cuadra con el IVA: ${sample.price} € en la API y ${shown} € en ${sample.productUrl}`);
  }
  return products.map((hit) => ({
    ...hit,
    price: rocafortWithVat(hit.price),
    regularPrice: rocafortWithVat(hit.regularPrice),
  }));
}

/** La ficha no enseña la referencia: solo sirve para el precio y el stock. */
function parseRocafortProduct(html, pageUrl) {
  const source = String(html || '');
  const product = source.match(/<div data-elementor-type="product"[^>]*class="([^"]*)"/i);
  if (!product) return null;
  return {
    productUrl: String(pageUrl || '').split('?')[0],
    ...rocafortPrices((source.match(/<p class="price"[\s\S]*?<\/p>/i) || [])[0]),
    currency: 'EUR',
    inStock: /(?:^|\s)instock(?:\s|$)/.test(product[1]),
    sku: null,
    categorySlugs: [...product[1].matchAll(/\bproduct_cat-([^\s"]+)/g)].map((match) => match[1]),
  };
}

/** El buscador de la web no encuentra referencias. La API sí, y el precio se lee en la ficha. */
async function rocafortLookup(fetchPage, query) {
  const code = String(query || '').trim().replace(/^200(?=\d{5}$)/, '');
  const raw = await fetchPage(`${ROCAFORT}/wp-json/wc/store/v1/products?search=${encodeURIComponent(code)}`);
  if (!raw) return null;
  const row = JSON.parse(raw).find((item) => sameSku(rocafortReference(item.sku), query));
  if (!row) return null;
  const hit = parseRocafortProduct(await fetchPage(row.permalink), row.permalink);
  return hit && { ...hit, sku: rocafortReference(row.sku), name: row.name || '' };
}

const SCALEXTRIC = 'https://scalextric.es';
/** Las tres gamas a 1/32 y 1/43. El resto son circuitos, accesorios, recambios y regalos. */
const SCALEXTRIC_CAR_CATEGORIES = ['19-coches-advance', '23-coches-compact', '26-coches-classic'];
const SCALEXTRIC_MAX_PAGES = 30;
const SCALEXTRIC_MAX_FAILURES = 5;
/** Son unas cien páginas de la misma web: va sin prisa y en paralelo a las demás tiendas. */
const SCALEXTRIC_DELAY_MS = 1000;

/** Un coche retirado no da 404: la web redirige a su categoría. */
async function fetchScalextricPage(url) {
  const html = await fetchShopPage(url);
  return html && /<body\b[^>]*\bid="category"/i.test(html) ? null : html;
}

/** El listado no enseña la referencia, pero sí las unidades que quedan. */
function scalextricListingCards(html) {
  const cards = [];
  for (const card of String(html || '').split(/<article[^>]*\bproduct-miniature\b/i).slice(1)) {
    const link = card.match(/product-title[^>]*>\s*<a[^>]*href="(https:\/\/scalextric\.es\/[^"?#]+\.html)"[^>]*>([^<]*)/i);
    if (!link) continue;
    const units = card.match(/\bavailable-qty="(-?\d+)"/i);
    const ean = link[1].match(/-(\d{13})\.html$/);
    cards.push({
      productUrl: ownText(link[1]),
      name: ownText(link[2].trim()),
      gtin: ean ? ownText(ean[1]) : null,
      // Los agotados no llevan unidades. Con -1 es una reserva.
      inStock: Number(units ? units[1] : 0) > 0,
    });
  }
  return cards;
}

/** Ficha PrestaShop con JSON-LD: la usan Scalextric y Avant Slot. */
function parsePrestaProduct(html, pageUrl) {
  const hit = parseJsonLdProduct(html, pageUrl);
  if (!hit) return null;
  // Los productos recomendados llevan aria-label en su precio tachado; el de la ficha, no.
  const regular = parseEuroAmount((html.match(/class="regular-price">\s*([^<]+)/i) || [])[1]);
  if (regular != null && hit.price != null && regular > hit.price) hit.regularPrice = regular;
  return hit;
}

async function listScalextricCards(fetchPage, pause) {
  const cards = new Map();
  for (const category of SCALEXTRIC_CAR_CATEGORIES) {
    for (let page = 1; page <= SCALEXTRIC_MAX_PAGES; page += 1) {
      if (page > 1 || cards.size > 0) await pause();
      const raw = await fetchPage(`${SCALEXTRIC}/${category}${page > 1 ? `?page=${page}` : ''}`);
      const found = scalextricListingCards(raw);
      if (found.length === 0) {
        if (page > 1) throw new Error('Listado Scalextric incompleto');
        break;
      }
      for (const card of found) {
        if (!isSpareProduct(card)) cards.set(card.productUrl, card);
      }
      if (!new RegExp(`[?&;]page=${page + 1}(?!\\d)`).test(raw)) break;
      if (page === SCALEXTRIC_MAX_PAGES) throw new Error('Listado Scalextric incompleto');
    }
  }
  if (cards.size === 0) throw new Error('Listado Scalextric vacío');
  // La tienda repite por error algún código de barras en dos coches distintos: ahí no vale.
  const uses = new Map();
  for (const { gtin } of cards.values()) uses.set(gtin, (uses.get(gtin) || 0) + 1);
  return [...cards.values()].map((card) => (uses.get(card.gtin) > 1 ? { ...card, gtin: null } : card));
}

/**
 * Coches en stock de la tienda oficial. La referencia, el precio y el stock salen de cada ficha.
 * Una ficha que falla no tumba el listado: si ya tenía oferta, se vuelve a comprobar al final.
 */
async function listScalextricStock(fetchPage, {
  delayMs = SCALEXTRIC_DELAY_MS,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
} = {}) {
  const pause = () => (delayMs > 0 ? sleep(delayMs) : null);
  const products = [];
  let failures = 0;
  for (const card of await listScalextricCards(fetchPage, pause)) {
    if (!card.inStock) continue;
    await pause();
    let hit = null;
    try {
      hit = parsePrestaProduct(await fetchPage(card.productUrl) || '', card.productUrl);
    } catch {
      /* se cuenta abajo como ficha sin leer */
    }
    if (!hit || !hit.sku) {
      failures += 1;
      if (failures >= SCALEXTRIC_MAX_FAILURES) throw new Error('No se han podido leer las fichas de Scalextric');
      continue;
    }
    products.push({ ...hit, gtin: card.gtin });
  }
  if (products.length === 0) throw new Error('Listado Scalextric sin stock');
  return products;
}

/** Su robots.txt no permite usar el buscador: se busca el código de barras en el listado. */
async function scalextricLookup(fetchPage, query) {
  if (!/^\d{13}$/.test(query)) return null;
  const card = (await listScalextricCards(fetchPage, () => null)).find((item) => item.gtin === query);
  if (!card) return null;
  const html = await fetchPage(card.productUrl);
  return html ? parsePrestaProduct(html, card.productUrl) : null;
}

const AVANT_SLOT = 'https://avantslot.com';
const AVANT_SLOT_CAR_CATEGORIES = ['54-coches-on-track', '55-coches-off-track', '37-exclusivos'];
const AVANT_SLOT_MAX_PAGES = 20;
/**
 * HobbyClassic, Octane y otras marcas que distribuye llevan guion en la referencia (HCP-239);
 * las suyas, no (AV52304A, WRC002). Aquí solo entra lo suyo: es la tienda de su marca.
 */
const AVANT_SLOT_REFERENCE = /-([a-z]{2,5}\d+[a-z]*)$/i;
const AVANT_SLOT_OTHER_BRAND = /-(?:hcp|hsr|oc|cl)-\d+[a-z]*$/i;

/** Un coche retirado da 403, no 404. Solo se consulta si el listado se acaba de leer bien. */
async function fetchAvantSlotProduct(url) {
  try {
    return await fetchShopPage(url);
  } catch (err) {
    if (err && err.message === 'HTTP 403') return null;
    throw err;
  }
}

/** La referencia cierra la URL de cada coche. Los agotados no llevan botón de compra. */
function avantSlotListingHits(html) {
  const hits = [];
  for (const card of String(html || '').split(/<article[^>]*\bproduct-miniature\b/i).slice(1)) {
    const link = card.match(/product-title[^>]*>\s*<a[^>]*href="(https:\/\/avantslot\.com\/[^"?#]+)"[^>]*>([^<]*)/i);
    if (!link || AVANT_SLOT_OTHER_BRAND.test(link[1])) continue;
    const sku = link[1].match(AVANT_SLOT_REFERENCE);
    if (!sku) continue;
    const price = parseEuroAmount((card.match(/class="price\b[^"]*"[^>]*>\s*([^<]+)/i) || [])[1]);
    const regular = parseEuroAmount((card.match(/class="regular-price[^"]*"[^>]*>\s*([^<]+)/i) || [])[1]);
    const hit = {
      productUrl: ownText(link[1]),
      sku: ownText(sku[1].toUpperCase()),
      name: ownText(link[2].trim()),
      price,
      currency: 'EUR',
      inStock: /data-button-action="add-to-cart"/i.test(card) && !/product-flag out_of_stock/i.test(card),
    };
    if (regular != null && price != null && regular > price) hit.regularPrice = regular;
    hits.push(hit);
  }
  return hits;
}

async function listAvantSlotCatalog(fetchPage) {
  const products = new Map();
  for (const category of AVANT_SLOT_CAR_CATEGORIES) {
    for (let page = 1; page <= AVANT_SLOT_MAX_PAGES; page += 1) {
      const raw = await fetchPage(`${AVANT_SLOT}/catalogo/${category}${page > 1 ? `?page=${page}` : ''}`);
      const hits = avantSlotListingHits(raw);
      if (hits.length === 0) {
        if (page > 1) throw new Error('Listado Avant Slot incompleto');
        break;
      }
      for (const hit of hits) products.set(hit.productUrl, hit);
      if (!new RegExp(`[?&;]page=${page + 1}(?!\\d)`).test(raw)) break;
      if (page === AVANT_SLOT_MAX_PAGES) throw new Error('Listado Avant Slot incompleto');
    }
  }
  if (products.size === 0) throw new Error('Listado Avant Slot vacío');
  return [...products.values()];
}

/** Su robots.txt no permite usar el buscador: la referencia se busca en el listado. */
async function avantSlotLookup(fetchPage, query) {
  return (await listAvantSlotCatalog(fetchPage)).find((hit) => sameSku(hit.sku, query)) || null;
}

const SRC = 'https://src.es';
/** Todos sus coches, también los agotados. A «coches» le faltan algunos que sí están en stock. */
const SRC_CARS = 'coches-por-marca';
/**
 * Sus referencias son solo cinco cifras (50007), como las de Ninco y otras marcas:
 * se buscan únicamente entre las fichas de SRC, lleven o no el prefijo.
 */
const SRC_BRAND = {
  name: /\bSRC\b|slot racing company/i,
  prefix: /^SRC[\s.-]*/i,
  code: 'SRC',
};

/** Una «Reserva» cobra solo la señal: ni su precio ni su stock son los del coche. */
async function listSrcCatalog(fetchPage) {
  const products = await listShopifyCollection(SRC, SRC_CARS, fetchPage, { country: 'ES' });
  return products.filter((hit) => !/^\s*(?:reserva|preventa)\b/i.test(hit.name));
}

/** La ficha con el precio de España. */
function fetchSrcProduct(url) {
  return fetchShopPage(`${url.split('?')[0]}?country=ES`);
}

/** Busca por referencia solo si la ficha es de la marca de la tienda. */
function onlyOwnBrand(adapter, brand) {
  return {
    ...adapter,
    ownBrand: brand,
    findByReference: async (item) => {
      if (!brand.name.test(item.brand || '')) return null;
      return adapter.findByReference({ ...item, reference: String(item.reference || '').replace(brand.prefix, '') });
    },
  };
}

const catalogShopAdapters = [
  withListProducts(createShopAdapter({
    key: 'evotec',
    origin: 'https://evotecshop.com',
    searchUrl: (query) => `https://evotecshop.com/en/search?controller=search&search_query=${encodeURIComponent(query)}`,
    parse: parseEvotecProduct,
    candidates: evotecCandidates,
  }), (fetchPage) => listEvotecCatalog(fetchPage), { confirmMissing: true }),
  withListProducts(createShopAdapter({
    key: 'ministry-of-hobby',
    origin: 'https://www.ministryofhobby.com',
    searchUrl: (query) => `https://www.ministryofhobby.com/es/buscar?controller=search&s=${encodeURIComponent(query)}`,
    parse: parseDataProduct,
    candidates: (html) => itemListUrls(html, 'https://www.ministryofhobby.com'),
  }), (fetchPage) => listMinistryCatalog(fetchPage), { confirmMissing: true }),
  withListProducts(createShopAdapter({
    key: 'slot-car-union',
    origin: 'https://www.slotcar-union.com',
    searchUrl: (query) => `https://www.slotcar-union.com/en/search?controller=search&s=${encodeURIComponent(query)}`,
    parse: parseJsonLdProduct,
    candidates: (html, query) => listedOrLinked(html, 'https://www.slotcar-union.com', query),
  }), (fetchPage) => listSlotCarUnionStock(fetchPage), {
    confirmMissing: true,
    crawlDelayMs: SLOT_CAR_UNION_DELAY_MS,
  }),
  withListProducts(createShopAdapter({
    key: 'model-hobbyred',
    origin: 'https://model-hobbyred.com',
    lookupOnly: true,
    lookup: (fetchPage, query) => wooStoreLookup('https://model-hobbyred.com', fetchPage, query),
    searchUrl: (query) => `https://model-hobbyred.com/wp-json/wc/store/v1/products?search=${encodeURIComponent(query)}`,
    parse: parseWooProduct,
    candidates: () => [],
  }), (fetchPage) => listWooCatalog('https://model-hobbyred.com', fetchPage, { category: 22 })),
  createShopAdapter({
    key: 'joaquimoslot',
    origin: 'https://www.joaquimoslot.com',
    searchUrl: (query) => `https://www.joaquimoslot.com/index.php?main_page=advanced_search_result&keyword=${encodeURIComponent(query)}`,
    parse: parseJoaquiProduct,
    candidates: joaquiCandidates,
  }),
  withListProducts(createShopAdapter({
    key: 'criccrac',
    origin: 'https://www.criccrac.com',
    lookupOnly: true,
    lookup: (fetchPage, query) => criccracLookup(query, fetchPage),
    searchUrl: () => 'https://www.criccrac.com/',
    parse: parseCricProduct,
    candidates: () => [],
  }), (fetchPage) => listCriccracStock(fetchPage), { confirmMissing: true }),
  withListProducts(createShopAdapter({
    key: 'htyc-slotshop',
    origin: 'https://www.htyc-slotshop.es',
    lookupOnly: true,
    lookup: (_fetchPage, query) => htycLookup(query),
    searchUrl: () => 'https://www.htyc-slotshop.es/',
    parse: parseJsonLdProduct,
    candidates: () => [],
  }), () => listHtycProducts()),
  {
    ...createShopAdapter({
      key: 'aloyshop',
      origin: 'https://www.aloyshop.com',
      searchUrl: (query) => `https://www.aloyshop.com/es/buscar?controller=search&orderby=quantity&orderway=desc&search_query=${encodeURIComponent(query)}`,
      parse: parseAloyProduct,
      candidates: aloyCandidates,
    }),
    listReferences: () => listAloyReferences(fetchShopPage),
  },
  withListProducts(createShopAdapter({
    key: 'slotmania',
    origin: 'https://slotmania.es',
    searchUrl: (query) => `https://slotmania.es/es/busqueda?search_query=${encodeURIComponent(query)}`,
    parse: parseSlotmaniaProduct,
    candidates: slotmaniaCandidates,
  }), (fetchPage) => listSlotmaniaCatalog(fetchPage), { requiresChrome: true }),
  withListProducts(createShopAdapter({
    key: 'trofeslot',
    origin: 'https://trofeslot.com',
    lookupOnly: true,
    lookup: (fetchPage, query) => wooStoreLookup('https://trofeslot.com', fetchPage, query),
    searchUrl: (query) => `https://trofeslot.com/wp-json/wc/store/v1/products?search=${encodeURIComponent(query)}`,
    parse: parseWooProduct,
    candidates: () => [],
  }), (fetchPage) => listWooCatalog('https://trofeslot.com', fetchPage)),
  withListProducts(createShopAdapter({
    key: 'speedslot',
    origin: 'https://www.speedslot.es',
    lookupOnly: true,
    lookup: (fetchPage, query) => wooStoreLookup('https://www.speedslot.es', fetchPage, query),
    searchUrl: (query) => `https://www.speedslot.es/wp-json/wc/store/v1/products?search=${encodeURIComponent(query)}`,
    parse: parseWooProduct,
    candidates: () => [],
  }), (fetchPage) => listWooCatalog('https://www.speedslot.es', fetchPage, { category: 344 })),
  withListProducts(createShopAdapter({
    key: 'gdxslot',
    origin: 'https://gdxslot.com',
    lookupOnly: true,
    lookup: (fetchPage, query) => gdxLookup(fetchPage, query),
    searchUrl: () => 'https://gdxslot.com/',
    parse: parseWooProduct,
    candidates: () => [],
  }), (fetchPage) => listWooCatalog('https://gdxslot.com', fetchPage, {
    categories: [15, 88],
    productHit: gdxProductHit,
  })),
  withListProducts(createShopAdapter({
    key: 'clickslot',
    origin: 'https://clickslot.shop',
    lookupOnly: true,
    lookup: (fetchPage, query) => shopifyLookup('https://clickslot.shop', fetchPage, query),
    searchUrl: (query) => `https://clickslot.shop/search/suggest.json?q=${encodeURIComponent(query)}&resources[type]=product`,
    parse: parseShopifyProduct,
    candidates: () => [],
  }), (fetchPage) => listShopifyCollection('https://clickslot.shop', 'coches', fetchPage)),
  withListProducts(createShopAdapter({
    key: 'cocheslot',
    origin: 'https://www.cocheslot.net',
    searchUrl: (query) => `https://www.cocheslot.net/busqueda?controller=search&s=${encodeURIComponent(query)}`,
    parse: parseCocheslotProduct,
    candidates: cocheslotCandidates,
  }), (fetchPage) => listCocheslotCatalog(fetchPage)),
  withListProducts(createShopAdapter({
    key: 'rocafort',
    origin: ROCAFORT,
    lookupOnly: true,
    lookup: rocafortLookup,
    searchUrl: () => `${ROCAFORT}/`,
    parse: parseRocafortProduct,
    candidates: () => [],
  }), (fetchPage) => listRocafortCatalog(fetchPage), { confirmMissing: true }),
  withListProducts(createShopAdapter({
    key: 'scalextric',
    origin: SCALEXTRIC,
    lookupOnly: true,
    lookup: (_fetchPage, query) => scalextricLookup(fetchShopPage, query),
    searchUrl: () => `${SCALEXTRIC}/`,
    parse: parsePrestaProduct,
    candidates: () => [],
  }, { fetchPage: fetchScalextricPage }), (fetchPage) => listScalextricStock(fetchPage), {
    confirmMissing: true,
    crawlDelayMs: SCALEXTRIC_DELAY_MS,
  }),
  withListProducts(createShopAdapter({
    key: 'avantslot',
    origin: AVANT_SLOT,
    lookupOnly: true,
    lookup: (_fetchPage, query) => avantSlotLookup(fetchShopPage, query),
    searchUrl: () => `${AVANT_SLOT}/`,
    parse: parsePrestaProduct,
    candidates: () => [],
  }, { fetchPage: fetchAvantSlotProduct }), (fetchPage) => listAvantSlotCatalog(fetchPage), { confirmMissing: true }),
  onlyOwnBrand(withListProducts(createShopAdapter({
    key: 'src',
    origin: SRC,
    lookupOnly: true,
    lookup: async (_fetchPage, query) => (await listSrcCatalog(fetchShopPage)).find((hit) => sameSku(hit.sku, query)) || null,
    searchUrl: () => `${SRC}/`,
    parse: parseShopifyProduct,
    candidates: () => [],
  }, { fetchPage: fetchSrcProduct }), (fetchPage) => listSrcCatalog(fetchPage)), SRC_BRAND),
];

module.exports = {
  createShopAdapter,
  catalogShopAdapters,
  wooStoreLookup,
  listWooCatalog,
  gdxProductHit,
  gdxLookup,
  parseJoaquiProduct,
  joaquiCandidates,
  parseCricProduct,
  criccracCards,
  criccracLookup,
  listCriccracStock,
  evotecListingHits,
  listEvotecCatalog,
  ministryListingHits,
  listMinistryCatalog,
  slotCarUnionListingHits,
  listSlotCarUnionStock,
  listAloyReferences,
  htycProductHit,
  listHtycProducts,
  parseSlotmaniaProduct,
  slotmaniaCandidates,
  slotmaniaListingHits,
  slotmaniaCarCategories,
  listSlotmaniaCatalog,
  shopifyCatalogHits,
  listShopifyCollection,
  shopifyLookup,
  parseShopifyProduct,
  cocheslotListingHits,
  listCocheslotCatalog,
  cocheslotCandidates,
  parseCocheslotProduct,
  parseAloyProduct,
  aloyCandidates,
  rocafortWithVat,
  listRocafortCatalog,
  parseRocafortProduct,
  fetchScalextricPage,
  listScalextricStock,
  parsePrestaProduct,
  avantSlotListingHits,
  fetchAvantSlotProduct,
  listAvantSlotCatalog,
  listSrcCatalog,
};
