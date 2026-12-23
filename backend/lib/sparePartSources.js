/**
 * Secciones de recambios de las tiendas. Los adaptadores de ofertas solo leen coches,
 * así que estas se piden aparte. Cada sección lleva el tipo de pieza que contiene,
 * que se usa cuando el nombre no lo dice.
 */
const {
  listWooCatalog,
  evotecListingHits,
  ministryListingHits,
  criccracCards,
} = require('./shopAdapters/catalogShops');

const MAX_PAGES = 30;

const EVOTEC_SECTIONS = {
  '41-pinones': 'pinion',
  '271-coronas-en-linea': 'crown',
  '272-coronas-anglewinder': 'crown',
  '273-coronas-transversales': 'crown',
  '97-coronas-1-24': 'crown',
  '35-motores': 'motor',
  '268-neumaticos-goma': 'neumaticos',
  '40-neumaticos': 'neumaticos',
  '267-ruedas-espuma': 'wheel',
  '274-llantas-plastico': 'rim',
  '275-llantas-metalicas': 'rim',
  '36-ejes': 'axle',
  '45-guias': 'guide',
  '46-trencillas': 'trencillas',
  '43-cojinetes': 'cojinetes',
  '48-tornillos': 'tornillos',
  '302-stoppers-y-centradores': 'stoppers',
  '47-cable': 'cables',
  '77-aceites': 'aceite',
  '64-soportes-de-motor': null,
};

const MINISTRY_SECTIONS = {
  '40-pinones': 'pinion',
  '196-coronas': 'crown',
  '38-motores': 'motor',
  '42-neumaticos': 'neumaticos',
  '41-llantas-y-tapacubos': 'rim',
  '45-ejes': 'axle',
  '213-guia': 'guide',
  '214-trencillas': 'trencillas',
  '194-tornillos': 'tornillos',
  '218-separadores': 'topes_y_centradores',
  '162-llantas-y-neumaticos': null,
  '160-transmision': null,
};

const CRICCRAC_SECTIONS = {
  '387-pinones': 'pinion',
  '183-coronas-transversales': 'crown',
  '385-coronas-en-linea': 'crown',
  '185-motores-completos': 'motor',
  '384-neumaticos': 'neumaticos',
  '176-llantas-tapacubos': 'rim',
  '177-ruedas-delanteras': 'wheel',
  '178-ruedas-posteriores': 'wheel',
  '182-ejes': 'axle',
  '693-guia-accesorios-guia': 'guide',
  '171-trencilla': 'trencillas',
  '173-cojinetes-arandelas': 'cojinetes',
  '383-tornilleria': 'tornillos',
  '174-muelles-suspensiones': 'suspension',
  '225-aceites': 'aceite',
};

const TROFESLOT_SPARES = 337;
const TROFESLOT_TYPES = [
  ['pinones', 'pinion'], ['coronas', 'crown'], ['motores', 'motor'], ['neumaticos', 'neumaticos'],
  ['llantas', 'rim'], ['ejes', 'axle'], ['guias', 'guide'], ['trencillas', 'trencillas'],
  ['cojinetes', 'cojinetes'], ['tornilleria', 'tornillos'], ['stoppers', 'stoppers'],
  ['separadores', 'topes_y_centradores'], ['chasis', 'chassis'], ['cables', 'cables'],
  ['terminales', 'cables'], ['suspensiones-y-muelles', 'suspension'], ['herramientas', 'herramienta'],
];

/**
 * Lee cada sección página a página. Una sección que falla no tira las demás: su error
 * sale en `errors` y las piezas que ya estaban en el catálogo no se tocan.
 */
async function readSections({ sections, pageUrl, parse, hasNext, fetchPage }) {
  const products = [];
  const errors = [];
  for (const [section, type] of Object.entries(sections)) {
    try {
      for (let page = 1; page <= MAX_PAGES; page += 1) {
        const html = await fetchPage(pageUrl(section, page));
        const hits = html ? parse(html) : [];
        for (const hit of hits) products.push({ hit, type });
        if (hits.length === 0 || !hasNext(html, page)) break;
      }
    } catch (err) {
      errors.push(`${section}: ${err?.message || err}`);
    }
  }
  return { products, errors };
}

const nextPageLink = (param) => (html, page) => new RegExp(`[?&;]${param}=${page + 1}(?!\\d)`).test(html);

const SPARE_PART_SOURCES = {
  trofeslot: async (fetchPage) => {
    const hits = await listWooCatalog('https://trofeslot.com', fetchPage, { category: TROFESLOT_SPARES });
    const typeOf = (hit) => (TROFESLOT_TYPES.find(([slug]) => (hit.categorySlugs || []).includes(slug)) || [])[1] || null;
    return { products: hits.map((hit) => ({ hit, type: typeOf(hit) })), errors: [] };
  },
  evotec: (fetchPage) => readSections({
    sections: EVOTEC_SECTIONS,
    pageUrl: (section, page) => `https://evotecshop.com/es/${section}?n=100${page > 1 ? `&p=${page}` : ''}`,
    parse: evotecListingHits,
    hasNext: nextPageLink('p'),
    fetchPage,
  }),
  'ministry-of-hobby': (fetchPage) => readSections({
    sections: MINISTRY_SECTIONS,
    pageUrl: (section, page) => `https://www.ministryofhobby.com/es/${section}${page > 1 ? `?page=${page}` : ''}`,
    parse: ministryListingHits,
    hasNext: nextPageLink('page'),
    fetchPage,
  }),
  criccrac: (fetchPage) => readSections({
    sections: CRICCRAC_SECTIONS,
    pageUrl: (section, page) => `https://www.criccrac.com/categoria/${section}?pp=48${page > 1 ? `&page=${page}` : ''}`,
    parse: criccracCards,
    hasNext: (html) => /rel="next"/i.test(html),
    fetchPage,
  }),
};

module.exports = { SPARE_PART_SOURCES, readSections };
