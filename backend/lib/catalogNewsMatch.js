'use strict';

/**
 * Decide qué productos de las tiendas son coches sin ficha. En memoria y sin base de datos:
 * recibe productos y catálogo, y devuelve una fila por referencia.
 */

const { buildCatalogIndex, matchVehicle } = require('./catalogLinkMatcher');
const { normalizeCode } = require('./shopAdapters/productParse');

const MIN_CODE_LENGTH = 4;
const MAX_CODE_LENGTH = 20;
/** Fichas con el mismo comienzo de referencia que hacen falta para darlo por propio de una marca. */
const MIN_BRAND_EXAMPLES = 5;
const MIN_BRAND_SHARE = 0.95;

const ACCENTS = { acute: '\u0301', grave: '\u0300', circ: '\u0302', tilde: '\u0303', uml: '\u0308', cedil: '\u0327' };
const ENTITIES = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', acute: '´', rsquo: '’', ndash: '–' };

/** Nombre de la tienda en texto plano, en una línea. */
function cleanName(value) {
  return String(value || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Math.min(Number(code), 0x10ffff)))
    .replace(/&([a-z])(acute|grave|circ|tilde|uml|cedil);/gi, (_, letter, accent) => (
      (letter + ACCENTS[accent.toLowerCase()]).normalize('NFC')
    ))
    .replace(/&([a-z]+);/gi, (all, name) => ENTITIES[name.toLowerCase()] ?? all)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
}

function isPlausibleCode(code) {
  return code.length >= MIN_CODE_LENGTH && code.length <= MAX_CODE_LENGTH
    && /\d{2}/.test(code) && !/^(?:19|20)\d\d$/.test(code);
}

/** «AV52306» → «AV». Una solo numérica, por sus tres primeras cifras y su longitud. */
function referenceFamily(code) {
  const letters = code.match(/^[A-Z]+/);
  return letters ? letters[0] : `${code.slice(0, 3)}/${code.length}`;
}

/**
 * Para cada comienzo de referencia: su marca, si casi todas las fichas son de la misma, y si
 * el catálogo escribe esas referencias con guiones o espacios.
 */
function buildFamilies(items) {
  const families = new Map();
  for (const item of items) {
    const code = normalizeCode(item.reference);
    if (!code) continue;
    const key = referenceFamily(code);
    const family = families.get(key) || { total: 0, separated: 0, brands: new Map() };
    family.total += 1;
    if (/[^A-Z0-9]/i.test(String(item.reference).trim())) family.separated += 1;
    family.brands.set(item.manufacturer_id, (family.brands.get(item.manufacturer_id) || 0) + 1);
    families.set(key, family);
  }
  const result = new Map();
  for (const [key, family] of families) {
    const [brandId, best] = [...family.brands].sort((a, b) => b[1] - a[1])[0];
    const sure = best >= MIN_BRAND_EXAMPLES && best / family.total >= MIN_BRAND_SHARE;
    result.set(key, { brandId: sure ? brandId : null, separated: family.separated * 2 > family.total });
  }
  return result;
}

const eanOf = (value) => {
  const digits = String(value || '').replace(/\D/g, '');
  return digits.length >= 12 && digits.length <= 14 ? digits : null;
};
const trimZeros = (ean) => String(ean || '').replace(/\D/g, '').replace(/^0+/, '');

/** RCSW0082 y RCSW82 son la misma referencia de Sideways. */
const foldCode = (code) => code.replace(/^RCSW0+(?=\d)/, 'RCSW');

function buildLookup({ items, aliases }) {
  const byCode = new Map();
  const byEan = new Map();
  const put = (map, key, id) => { if (key && !map.has(key)) map.set(key, id); };
  for (const row of items) {
    put(byCode, foldCode(normalizeCode(row.reference)), row.id);
    put(byEan, trimZeros(row.ean), row.id);
  }
  for (const row of aliases) {
    put(byCode, foldCode(normalizeCode(row.alias_reference)), row.catalog_item_id);
    put(byEan, trimZeros(row.ean), row.catalog_item_id);
  }
  return ({ code, ean }) => byCode.get(foldCode(code)) || (ean && byEan.get(trimZeros(ean))) || null;
}

/** Junta por referencia los productos de las distintas tiendas. */
function groupProducts(products, knownCodes) {
  const groups = new Map();
  for (const { shop, brandCode = '', hit } of products) {
    let code = normalizeCode(String(hit.sku || '').replace(/^referencia\s*:\s*/i, ''));
    if (brandCode && !code.startsWith(brandCode)) code = brandCode + code;
    const name = cleanName(hit.name);
    if (!isPlausibleCode(code) || name.length < 3) continue;
    const key = foldCode(code);
    const group = groups.get(key) || { code: key, ean: null, references: [], shops: [] };
    group.ean = group.ean || eanOf(hit.gtin);
    group.references.push(brandCode ? code : String(hit.sku).trim().toUpperCase());
    if (!group.shops.some((entry) => entry.shop === shop)) {
      group.shops.push({
        shop,
        url: hit.productUrl,
        name,
        price: hit.price ?? null,
        currency: hit.currency || 'EUR',
        // null: el listado de esa tienda no dice si queda.
        in_stock: typeof hit.inStock === 'boolean' ? hit.inStock : null,
      });
    }
    groups.set(key, group);
  }
  mergeShopPrefixes(groups, knownCodes);
  return [...groups.values()];
}

/**
 * Hay tiendas que añaden letras suyas: SUH4261 es H4261, y REVORS0240 es RS0240. Se unen si la
 * referencia sin ellas la tiene hoy otra tienda o ya estaba apuntada.
 */
function mergeShopPrefixes(groups, knownCodes) {
  for (const [code, group] of [...groups]) {
    const letters = code.match(/^[A-Z]*/)[0].length;
    for (let i = 1; i < letters && code.length - i >= MIN_CODE_LENGTH; i += 1) {
      const realCode = code.slice(i);
      const real = groups.get(realCode);
      if (!real && !knownCodes.has(realCode)) continue;
      groups.delete(code);
      if (real) {
        const shops = new Set(real.shops.map((entry) => entry.shop));
        real.shops.push(...group.shops.filter((entry) => !shops.has(entry.shop)));
        real.ean = real.ean || group.ean;
      } else {
        groups.set(realCode, { ...group, code: realCode, references: [realCode] });
      }
      break;
    }
  }
}

/** Misma referencia con otro prefijo, o mismo nombre en la misma marca con otra referencia. */
function similarItem(index, { reference, brand, name }) {
  const [best] = matchVehicle(index, { reference, manufacturer: brand, model: name }).candidates;
  if (!best) return null;
  const has = (reason) => best.reasons.includes(reason);
  if (has('dorsal_different') || has('brand_different') || has('name_conflict')) return null;
  return has('ref_prefix') || has('ref_suffix') || has('name_same') ? best.id : null;
}

/**
 * @param {{ shop: string, brandCode?: string, hit: object }[]} products productos sin ficha
 * @param {{ items: object[], aliases: object[], brands: object[] }} catalog completo, con descatalogados
 * @param {Set<string>} [knownCodes] referencias ya apuntadas otros días
 */
async function findMissingCars(products, catalog, knownCodes = new Set()) {
  const lookup = buildLookup(catalog);
  const families = buildFamilies(catalog.items);
  const index = buildCatalogIndex(catalog);
  const brandNames = new Map(catalog.brands.map((brand) => [brand.id, brand.name]));
  const rows = [];
  for (const group of groupProducts(products, knownCodes)) {
    if (lookup(group)) continue;
    // Puntuar el parecido cuesta unos milisegundos: se cede el hilo para no bloquear la web.
    if (rows.length % 50 === 49) await new Promise((resolve) => { setImmediate(resolve); });
    const family = families.get(referenceFamily(group.code));
    const separated = family?.separated && group.references.find((ref) => /[^A-Z0-9]/.test(ref));
    const brandId = family?.brandId || null;
    const shopName = [...group.shops].sort((a, b) => b.name.length - a.name.length)[0].name;
    rows.push({
      reference_code: group.code,
      reference: separated || normalizeCode(group.references[0]),
      ean: group.ean,
      shop_name: shopName,
      shops: group.shops,
      manufacturer_id: brandId,
      similar_item_id: similarItem(index, {
        reference: group.code, brand: brandNames.get(brandId) || '', name: shopName,
      }),
    });
  }
  return rows;
}

module.exports = { buildLookup, cleanName, findMissingCars };
