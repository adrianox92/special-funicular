/**
 * Convierte un producto del listado de una tienda en una ficha del catálogo de recambios.
 * Lo que el nombre no dice con claridad se queda en null: lo rellena el usuario.
 */
const { normalizeCode } = require('./shopAdapters/productParse');

const NAMED_ENTITIES = {
  amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ',
  ntilde: 'ñ', Ntilde: 'Ñ', aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú',
  Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', uuml: 'ü', Uuml: 'Ü',
  ordm: 'º', deg: '°', oslash: 'ø', Oslash: 'Ø', middot: '·', ndash: '–', hellip: '…',
};

function cleanText(value) {
  return String(value || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&([a-z]+);/gi, (all, name) => NAMED_ENTITIES[name] ?? all)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function plain(value) {
  return cleanText(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function words(value) {
  return plain(value).split(/[^a-z0-9]+/).filter(Boolean);
}

/**
 * Palabra del nombre → tipo. Manda la primera que aparece: «Tornillo para llanta» es un
 * tornillo. Con null, la palabra dice que no es ninguna de las categorías del inventario.
 */
const TYPE_WORDS = new Map(Object.entries({
  pinion: 'pinon pinones pinion pinions',
  crown: 'corona coronas crown crowns gear gears',
  motor: 'motor motores motors',
  neumaticos: 'neumatico neumaticos neum goma gomas tyre tyres tire tires',
  rim: 'llanta llantas rim rims',
  wheel: 'rueda ruedas wheel wheels',
  axle: 'eje ejes axle axles',
  guide: 'guia guias guide guides',
  trencillas: 'trencilla trencillas braid braids',
  cojinetes: 'cojinete cojinetes rodamiento rodamientos bearing bearings bushing bushings',
  tornillos: 'tornillo tornillos tornilleria tuerca tuercas esparrago esparragos prisionero prisioneros screw screws nut nuts',
  stoppers: 'stopper stoppers',
  topes_y_centradores: 'tope topes separador separadores espaciador espaciadores centrador centradores arandela arandelas spacer spacers',
  cables: 'cable cables terminal terminales',
  aceite: 'aceite aceites grasa grasas oil',
  limpiador: 'limpiador limpiadores cleaner',
  herramienta: 'llave llaves extractor destornillador herramienta herramientas util tool tools',
  chassis: 'chasis chassis',
  suspension: 'suspension suspensiones muelle muelles amortiguador amortiguadores spring springs',
  electronica: 'esc chip decoder decodificador',
  null: 'soporte soportes bancada bancadas adaptador adaptadores polea poleas correa correas tapacubos '
    + 'support mount brida cuna iman imanes estuche kit carroceria carrocerias interior lexan aleron contrapeso contrapesos lastre',
}).flatMap(([type, list]) => list.split(' ').map((word) => [word, type === 'null' ? null : type])));

const NAME_WORDS_TO_READ = 6;

function axlePosition(name) {
  const list = words(name);
  const front = list.some((word) => /^(delanter[oa]s?|del|front)$/.test(word));
  const rear = list.some((word) => /^(traser[oa]s?|tras|posterior(es)?|rear)$/.test(word));
  if (front === rear) return null;
  return front ? 'front' : 'rear';
}

/** El inventario separa llantas y ruedas por eje. Sin ese dato, la categoría la elige el usuario. */
function toInventoryCategory(type, name) {
  if (type !== 'rim' && type !== 'wheel') return type;
  const position = axlePosition(name);
  return position ? `${position}_${type}` : null;
}

/** Sin una palabra conocida en el nombre se usa el tipo de la sección de la tienda. */
function partType(name, sectionType = null) {
  const list = words(name).slice(0, NAME_WORDS_TO_READ).map((word) => word.replace(/^\d+x(?=[a-z])/, ''));
  // En inglés el tipo va al final: «Motor Support», «motor mount».
  if (list.includes('support') || list.includes('mount')) return null;
  const known = list.find((word) => TYPE_WORDS.has(word));
  return known === undefined ? sectionType : TYPE_WORDS.get(known);
}

const TEETH_RANGE = { pinion: [5, 22], crown: [18, 70] };

function parseTeeth(name, type) {
  const range = TEETH_RANGE[type];
  if (!range) return null;
  const text = plain(name);
  const found = new Set();
  const collect = (pattern) => {
    for (const match of text.matchAll(pattern)) {
      const value = Number(match[1]);
      if (value >= range[0] && value <= range[1]) found.add(value);
    }
  };
  collect(/(?<![\d.,/])(\d{1,2})\s*-?(?:dientes|teeth|tooth|d|t|z)(?![a-z0-9])/g);
  collect(/(?<![a-z0-9])z\s?-?(\d{1,2})(?![\d.,])/g);
  // «Corona 24 Inline»: el número pegado al nombre de la pieza, si no es una medida.
  if (found.size === 0) collect(/(?:pinon|pinion|corona)\s(\d{1,2})(?![\d.,/])(?!\s*(?:mm|x|y|a|\+)(?![a-z]))/g);
  // «Piñones 9d y 10d» no tiene un único valor.
  return found.size === 1 ? [...found][0] : null;
}

function parseRpm(name, type) {
  if (type !== 'motor') return null;
  const text = plain(name);
  const full = text.match(/(?<!\d)(\d{2,3})[.,]?(\d{3})\s*(?:rpm|r\.p\.m)/);
  if (full) return Number(`${full[1]}${full[2]}`);
  const bare = text.match(/(?<![\d.,])(\d{2})[.,]?([05]00)(?![\d.,])/);
  if (bare) return Number(`${bare[1]}${bare[2]}`);
  const short = text.match(/(?<![\d.,])(\d{2}(?:[.,]\d)?)\s*k(?:\s*rpm)?(?![a-z0-9])/);
  return short ? Math.round(Number(short[1].replace(',', '.')) * 1000) : null;
}

function parseSize(name, type) {
  const text = plain(name).replace(/(\d),(\d)/g, '$1.$2');
  if (type === 'neumaticos' || type === 'rim' || type === 'wheel') {
    const match = text.match(/(?<![\d./])(\d{2}(?:\.\d+)?)\s*(?:mm)?\s*x\s*([3-9](?:\.\d+)?|\d{2}(?:\.\d+)?)(?![\d/])/);
    return match ? `${match[1]} x ${match[2]} mm` : null;
  }
  if (type === 'axle') {
    const lengths = [...text.matchAll(/(?<![\d./])(\d{2}(?:\.\d+)?)\s*mm/g)].map((match) => match[1]);
    return lengths.length === 1 ? `${lengths[0]} mm` : null;
  }
  return null;
}

/** Marca escrita en el nombre. Va antes que el prefijo de la referencia. */
const BRAND_NAMES = [
  ['NSR', /\bnsr\b/],
  ['Slot.it', /\bslot[. ]it\b/],
  ['Scaleauto', /\bscaleauto\b/],
  ['Sloting Plus', /\bsloting ?plus\b/],
  ['Policar', /\bpolicar\b/],
  ['BRM', /\bbrm\b/],
  ['Mustang Slot', /\bmustang slot\b/],
  ['Mitoos', /\bmitoos\b/],
  ['Thunder Slot', /\bthunder ?slot\b/],
  ['Black Arrow', /\bblack ?arrow\b/],
  ['Avant Slot', /\bavant ?slot\b/],
  ['Sideways', /\bsideways\b/],
  ['Revoslot', /\brevo ?slot\b/],
];

/** Solo prefijos que usa una única marca. */
const BRAND_PREFIXES = [
  ['NSR', /^NSR\d/],
  ['Slot.it', /^SI[A-Z]{2}\d/],
  ['Sloting Plus', /^SP\d{6}/],
  ['Scaleauto', /^SC\d{4}/],
  ['BRM', /^BRMS?\d/],
  ['Sideways', /^SW[A-Z0-9]*\d/],
  ['Mitoos', /^M\d{3}[A-Z]?$/],
  ['Avant Slot', /^AV\d{5}/],
  ['Policar', /^PO(?:PCH|CH|PWH|PPT|HR|PPA)\d/],
];

const BRAND_LABELS = new Map([
  ...BRAND_NAMES.map(([label]) => [normalizeCode(label), label]),
  // Nombres con los que alguna tienda etiqueta la misma marca.
  ['BRMMODELS', 'BRM'],
  ['SIDEWAYSBYRACER', 'Sideways'],
  ['CARTRIXMITOOS', 'Mitoos'],
]);

/** Prefijos que añade una tienda a la referencia del fabricante. */
function manufacturerCode(bare) {
  return bare
    .replace(/^SLP(?=\d{6})/, 'SP')
    .replace(/^RCSW/, 'SW')
    .replace(/^CXM(?=\d{3}[A-Z]?$)/, 'M');
}

function parseBrand({ brand, name, code }) {
  const stated = cleanText(brand);
  if (stated) return BRAND_LABELS.get(normalizeCode(stated)) || stated;
  // «Tornillo para NSR» no es de NSR.
  const text = plain(name).replace(/\b(?:para|for|p\/|compatible(?: con)?)\s.*$/, '');
  const byPrefix = BRAND_PREFIXES.find(([, pattern]) => pattern.test(code));
  if (byPrefix) return byPrefix[0];
  const byName = BRAND_NAMES.filter(([, pattern]) => pattern.test(text));
  return byName.length === 1 ? byName[0][0] : null;
}

function cleanReference(sku) {
  return cleanText(sku).replace(/^ref(?:erencia)?\s*[.:]+\s*/i, '').trim().toUpperCase();
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** «NSR7408 Piñón…» → «Piñón…». La referencia ya tiene su campo. */
function cleanName(name, reference) {
  const text = cleanText(name);
  const loose = reference.split(/[^A-Z0-9]+/).filter(Boolean).map(escapeRegExp).join('[\\s.-]*');
  const rest = loose
    ? text.replace(new RegExp(`^(?:ref\\.?:?\\s*)?${loose}(?![a-z0-9])[\\s:·–-]*`, 'i'), '').trim()
    : text;
  return (rest.length >= 4 ? rest : text).slice(0, 200);
}

/** Para encontrar «pinion» en una ficha en español y al revés. */
const TYPE_SEARCH_WORDS = {
  pinion: 'pinon pinion ritzel pignone',
  crown: 'corona crown gear',
  motor: 'motor engine motore',
  neumaticos: 'neumatico goma tyre tire reifen gomma',
  rim: 'llanta rim wheel felge cerchio',
  wheel: 'rueda wheel rad ruota',
  axle: 'eje axle achse asse',
  guide: 'guia guide leitkiel',
  trencillas: 'trencilla braid schleifer spazzola',
  cojinetes: 'cojinete rodamiento bearing bushing lager',
  tornillos: 'tornillo screw schraube vite',
  stoppers: 'stopper tope',
  topes_y_centradores: 'separador centrador spacer distanz',
  cables: 'cable kabel cavo',
  aceite: 'aceite oil ol olio',
  limpiador: 'limpiador cleaner reiniger',
  herramienta: 'herramienta tool werkzeug',
  chassis: 'chasis chassis telaio',
  suspension: 'suspension muelle spring',
  electronica: 'electronica electronics',
};

function buildSearchText({ name, brand, reference, code, type, teeth, rpm, size }) {
  const parts = [
    plain(name),
    plain(brand),
    normalizeCode(brand).toLowerCase(),
    plain(reference),
    normalizeCode(reference).toLowerCase(),
    code.toLowerCase(),
    TYPE_SEARCH_WORDS[type] || '',
    teeth ? `${teeth}d ${teeth}t ${teeth}z ${teeth} dientes teeth` : '',
    rpm ? `${rpm} rpm ${rpm / 1000}k` : '',
    size ? `${size.replace(/ (?:x|mm)\b ?/g, (part) => part.trim())} ${size}` : '',
  ];
  return [...new Set(parts.join(' ').split(/\s+/).filter(Boolean))].join(' ');
}

/**
 * @param {{ sku: string, name: string, productUrl?: string, brand?: string }} hit
 * @param {string|null} sectionType tipo de la sección de la tienda
 * @returns {object|null} fila de spare_part_catalog, o null si no se puede identificar
 */
function sparePartFromHit(hit, sectionType = null) {
  const reference = cleanReference(hit?.sku);
  const bare = manufacturerCode(normalizeCode(reference));
  if (bare.length < 3 || bare.length > 30 || !/\d/.test(bare)) return null;
  const name = cleanName(hit.name, reference);
  if (!/[a-z]{3}/.test(plain(name))) return null;

  const brand = parseBrand({ brand: hit.brand, name, code: bare });
  // Dos marcas pueden usar el mismo número: sin letras ni marca no identifica nada.
  const numeric = /^\d+$/.test(bare);
  if (numeric && !brand) return null;
  const code = numeric ? `${normalizeCode(brand)}${bare}` : bare;

  const type = partType(name, sectionType);
  const teeth = parseTeeth(name, type);
  const rpm = parseRpm(name, type);
  const size = parseSize(name, type);
  return {
    reference_code: code,
    reference,
    name,
    brand,
    category: toInventoryCategory(type, name),
    teeth,
    rpm,
    size,
    search_text: buildSearchText({ name, brand, reference, code, type, teeth, rpm, size }),
    source_url: hit.productUrl || null,
  };
}

module.exports = { sparePartFromHit, partType, plain };
