'use strict';

/**
 * Propone la ficha de catálogo más probable para vehículos de garaje sin enlazar.
 * Todo en memoria y sin acceso a base de datos: recibe filas y devuelve grupos puntuados.
 */

const { normalizeIdentityText } = require('./catalogCarIdentity');
const { detectSwappedVehicleFields } = require('./vehicleFieldSwap');

const HIGH_SCORE = 80;
const REVIEW_SCORE = 45;
/** Ventaja mínima sobre la segunda ficha para dar una propuesta por segura. */
const HIGH_MARGIN = 10;
const MAX_CANDIDATES = 5;
const MAX_NAME_POOL = 40;
const MIN_PARTIAL_REF = 4;

const REF_POINTS = {
  ean: 62,
  ref_exact: 60,
  ref_alias: 58,
  ref_prefix: 55,
  ref_in_name: 50,
  ref_suffix: 40,
  ref_variant: 30,
};

const PLACEHOLDER_REFERENCE =
  /^(?:n\/?a|s\/?[rn]|sin(?:\s+ref.*)?|no(?:\s+(?:tiene|ref.*))?|none|null|undefined|desconocid[oa]|unknown|ningun[oa]?|pendiente|x+|0+|[-_.?¿\s]+)$/i;

const STOPWORDS = new Set([
  'de', 'del', 'la', 'el', 'los', 'las', 'the', 'of', 'and', 'con', 'with', 'y',
  'slot', 'car', 'coche', 'ref', 'referencia', 'nº', 'n', 'no',
]);

const TOKEN_SYNONYMS = new Map(
  Object.entries({
    volkswagen: ['vw'],
    mercedes: ['mb'],
    chevrolet: ['chevy'],
    rojo: ['red', 'rosso', 'rot', 'rouge', 'roja'],
    azul: ['blue', 'blu', 'blau', 'bleu'],
    blanco: ['white', 'bianco', 'weiss', 'blanc', 'blanca'],
    negro: ['black', 'nero', 'schwarz', 'noir', 'negra'],
    amarillo: ['yellow', 'giallo', 'gelb', 'jaune', 'amarilla'],
    verde: ['green', 'grun', 'vert'],
    naranja: ['orange', 'arancio', 'arancione'],
    gris: ['grey', 'gray', 'grigio', 'grau'],
    plata: ['silver', 'argento', 'silber', 'plateado'],
  }).flatMap(([canonical, list]) => list.map((alias) => [alias, canonical])),
);

/** Marcas que en el garaje se usan indistintamente. */
const SIMILAR_BRANDS = [['scx', 'scalextric', 'tecnitoys']];

const DORSAL_PATTERN = /(?:#|\bn[º°]\s*|\bdorsal\s+|\bno\.\s*)(\d{1,3})\b/i;

function text(value) {
  return value == null ? '' : String(value).trim();
}

/** Solo letras y números: «SC-6021», «sc 6021» y «SC6021» son la misma referencia. */
function compact(value) {
  return normalizeIdentityText(value).replace(/ /g, '');
}

function cleanReference(value) {
  const ref = text(value);
  return PLACEHOLDER_REFERENCE.test(ref) ? '' : ref;
}

function extractDorsal(name, column) {
  const own = text(column).replace(/^#/, '').replace(/^0+(?=\d)/, '');
  if (own) return own;
  const match = text(name).match(DORSAL_PATTERN);
  return match ? match[1].replace(/^0+(?=\d)/, '') : '';
}

/** «GT 3» y «GT3» deben dar el mismo token. */
function joinSplitCodes(tokens) {
  const out = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const next = tokens[i + 1];
    if (/^[a-z]{1,3}$/.test(tokens[i]) && next && /^\d{1,3}$/.test(next) && !STOPWORDS.has(tokens[i])) {
      out.push(tokens[i] + next);
      i += 1;
    } else {
      out.push(tokens[i]);
    }
  }
  return out;
}

function nameTokens(name) {
  const withoutDorsal = text(name).replace(DORSAL_PATTERN, ' ');
  const tokens = normalizeIdentityText(withoutDorsal).split(' ').filter(Boolean);
  return new Set(
    joinSplitCodes(tokens)
      .filter((t) => !STOPWORDS.has(t))
      .map((t) => TOKEN_SYNONYMS.get(t) || t),
  );
}

function pushTo(map, key, value) {
  if (!key) return;
  const list = map.get(key);
  if (!list) map.set(key, [value]);
  else if (list[list.length - 1] !== value) list.push(value);
}

function stripVariantLetters(ref) {
  const base = ref.replace(/[a-z]{1,3}$/, '');
  return base.length >= MIN_PARTIAL_REF ? base : '';
}

/**
 * @param {{ items: object[], aliases?: object[], brands?: object[] }} catalog
 */
function buildCatalogIndex({ items = [], aliases = [], brands = [] }) {
  const prefixByBrandId = new Map(brands.map((b) => [b.id, compact(b.reference_prefix)]));
  const index = {
    entries: [],
    byId: new Map(),
    byRef: new Map(),
    byAlias: new Map(),
    byEan: new Map(),
    bySuffix: new Map(),
    byBaseRef: new Map(),
    byToken: new Map(),
    brands: new Set(),
    carMakes: new Set(),
    fuzzyTokens: new Map(),
    weights: new Map(),
    brandRelations: new Map(),
  };

  for (const item of items) {
    const brand = compact(item.manufacturer);
    const names = nameTokens(item.model_name);
    for (const t of nameTokens(item.manufacturer)) names.delete(t);
    const entry = {
      item,
      brand,
      ref: compact(item.reference),
      refPrefix: prefixByBrandId.get(item.manufacturer_id) || '',
      dorsal: extractDorsal(item.model_name, item.dorsal),
      names,
      tokens: new Set([...names, ...nameTokens(`${text(item.car_make)} ${text(item.car_model)}`)]),
      haystack: normalizeIdentityText(
        `${text(item.manufacturer)} ${text(item.model_name)} ${text(item.car_make)} ${text(item.car_model)}`,
      ),
    };
    index.entries.push(entry);
    index.byId.set(item.id, entry);
    if (brand) index.brands.add(brand);
    if (item.car_make) index.carMakes.add(compact(item.car_make));
    pushTo(index.byRef, entry.ref, entry);
    pushTo(index.byEan, compact(item.ean), entry);
    for (let i = 1; entry.ref.length - i >= MIN_PARTIAL_REF; i += 1) {
      pushTo(index.bySuffix, entry.ref.slice(i), entry);
    }
    pushTo(index.byBaseRef, stripVariantLetters(entry.ref) || entry.ref, entry);
    for (const token of entry.tokens) pushTo(index.byToken, token, entry);
  }

  for (const alias of aliases) {
    const entry = index.byId.get(alias.catalog_item_id);
    if (!entry) continue;
    pushTo(index.byAlias, compact(alias.alias_reference), entry);
    pushTo(index.byEan, compact(alias.ean), entry);
  }
  return index;
}

function tokenWeight(index, token) {
  const known = index.weights.get(token);
  if (known !== undefined) return known;
  const df = index.byToken.get(token)?.length || 0;
  const total = Math.max(index.entries.length, 1);
  // Una palabra que el catálogo no conoce resta, pero menos que una distintiva.
  const weight = df === 0 ? Math.log(1 + total) / 2 : Math.log(1 + total / df);
  index.weights.set(token, weight);
  return weight;
}

/** true si `a` y `b` difieren en una sola letra (cambio, hueco o intercambio contiguo). */
function isOneEditApart(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i += 1;
  if (a.slice(i + 1) === b.slice(i + 1)) return true;
  if (a.slice(i + 1) === b.slice(i) || a.slice(i) === b.slice(i + 1)) return true;
  return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
}

/** Corrige erratas («Posche») contra el vocabulario del catálogo. No toca códigos con números. */
function resolveToken(index, token) {
  if (index.byToken.has(token) || token.length < 5 || /\d/.test(token)) return token;
  if (index.fuzzyTokens.has(token)) return index.fuzzyTokens.get(token);
  let best = token;
  let bestDf = 0;
  for (const [known, list] of index.byToken) {
    if (known.length >= 5 && !/\d/.test(known) && list.length > bestDf && isOneEditApart(token, known)) {
      best = known;
      bestDf = list.length;
    }
  }
  index.fuzzyTokens.set(token, best);
  return best;
}

function compareBrands(index, vehicleBrand, itemBrand) {
  const key = `${vehicleBrand}|${itemBrand}`;
  let relation = index.brandRelations.get(key);
  if (!relation) {
    relation = brandRelationOf(index, vehicleBrand, itemBrand);
    index.brandRelations.set(key, relation);
  }
  return relation;
}

function brandRelationOf(index, vehicleBrand, itemBrand) {
  if (!vehicleBrand) return 'none';
  if (vehicleBrand === itemBrand) return 'same';
  const [short, long] =
    vehicleBrand.length < itemBrand.length ? [vehicleBrand, itemBrand] : [itemBrand, vehicleBrand];
  if (short.length >= 3 && short !== 'slot' && long.includes(short)) return 'similar';
  if (SIMILAR_BRANDS.some((set) => set.includes(vehicleBrand) && set.includes(itemBrand))) return 'similar';
  // Hay quien escribe la marca del coche real («Porsche») donde va la de slot.
  if (index.carMakes.has(vehicleBrand) && !index.brands.has(vehicleBrand)) return 'none';
  return index.brands.has(vehicleBrand) ? 'different' : 'unknown';
}

const BRAND_POINTS = { same: 20, similar: 12, none: 0, unknown: -15, different: -35 };

/** Códigos dentro del nombre que podrían ser una referencia («Porsche 911 ref. 50615»). */
function referencesInName(index, model) {
  const found = [];
  for (const word of text(model).split(/\s+/)) {
    const code = compact(word);
    if (code.length < 4 || (code.match(/\d/g) || []).length < 3 || /^(?:19|20)\d\d$/.test(code)) continue;
    if (index.byRef.has(code) || index.byAlias.has(code)) found.push(code);
  }
  return found;
}

function collectReferenceMatches(index, ref, model) {
  const matches = new Map();
  const add = (entries, kind) => {
    for (const entry of entries || []) {
      const current = matches.get(entry);
      if (!current || REF_POINTS[kind] > REF_POINTS[current]) matches.set(entry, kind);
    }
  };

  if (ref) {
    add(index.byRef.get(ref), 'ref_exact');
    add(index.byAlias.get(ref), 'ref_alias');
    if (ref.length >= 8) add(index.byEan.get(ref), 'ean');
    if (ref.length >= MIN_PARTIAL_REF) {
      for (const entry of index.bySuffix.get(ref) || []) {
        add([entry], entry.refPrefix && entry.refPrefix + ref === entry.ref ? 'ref_prefix' : 'ref_suffix');
      }
      for (let i = 1; ref.length - i >= MIN_PARTIAL_REF; i += 1) {
        add(index.byRef.get(ref.slice(i)), 'ref_suffix');
      }
      add(index.byBaseRef.get(stripVariantLetters(ref) || ref), 'ref_variant');
    }
  } else {
    for (const code of referencesInName(index, model)) {
      add(index.byRef.get(code), 'ref_in_name');
      add(index.byAlias.get(code), 'ref_in_name');
    }
  }
  return matches;
}

function collectNameMatches(index, tokens, brand) {
  const allowed = new Set(
    [...index.brands].filter((b) => !['different', 'unknown'].includes(compareBrands(index, brand, b))),
  );
  if (!allowed.size) return [];
  const shared = new Map();
  for (const token of tokens) {
    const weight = tokenWeight(index, token);
    for (const entry of index.byToken.get(token) || []) {
      if (allowed.has(entry.brand)) shared.set(entry, (shared.get(entry) || 0) + weight);
    }
  }
  return [...shared.entries()]
    .sort((x, y) => y[1] - x[1])
    .slice(0, MAX_NAME_POOL)
    .map(([entry]) => entry);
}

function nameSimilarity(index, tokens, entry) {
  const sum = (list) => [...list].reduce((acc, t) => acc + tokenWeight(index, t), 0);
  const vehicleTotal = sum(tokens);
  const itemTotal = sum(entry.names);
  if (!vehicleTotal || !itemTotal) return { recall: 0, precision: 0, value: 0 };
  const recall = sum([...tokens].filter((t) => entry.tokens.has(t))) / vehicleTotal;
  const precision = sum([...entry.names].filter((t) => tokens.has(t))) / itemTotal;
  return { recall, precision, value: 0.65 * recall + 0.35 * precision };
}

function scoreEntry(index, entry, vehicle, refKind) {
  const brandRelation = compareBrands(index, vehicle.brand, entry.brand);
  const name = nameSimilarity(index, vehicle.tokens, entry);
  const reasons = [];
  let score = BRAND_POINTS[brandRelation];

  if (refKind) {
    reasons.push(refKind);
    score += REF_POINTS[refKind] + 25 * name.value;
    if (name.value < 0.1 && vehicle.tokens.size >= 2 && entry.names.size >= 2) {
      score -= 20;
      reasons.push('name_conflict');
    }
  } else {
    score += 75 * name.value;
    if (vehicle.ref) {
      score -= 20;
      reasons.push('ref_mismatch');
    }
  }

  if (brandRelation === 'same' || brandRelation === 'similar') reasons.push(`brand_${brandRelation}`);
  if (brandRelation === 'different' || brandRelation === 'unknown') reasons.push('brand_different');
  if (name.value >= 0.8 && name.precision >= 0.75) reasons.push('name_same');
  else if (name.value >= 0.3) reasons.push('name_similar');

  let dorsalConflict = false;
  if (vehicle.dorsal && entry.dorsal) {
    if (vehicle.dorsal === entry.dorsal) {
      score += 8;
      reasons.push('dorsal_same');
    } else {
      score -= 12;
      dorsalConflict = true;
      reasons.push('dorsal_different');
    }
  }

  // Sin referencia, el nombre tiene que coincidir casi entero: otra decoración es otra ficha.
  const trustworthy = refKind
    ? true
    : brandRelation === 'same' && name.recall >= 0.95 && name.precision >= 0.75 && !dorsalConflict;
  return { entry, score: Math.max(0, Math.min(100, Math.round(score))), reasons, trustworthy };
}

function toCandidate({ entry, score, reasons }) {
  const { item } = entry;
  return {
    id: item.id,
    reference: text(item.reference),
    manufacturer: item.manufacturer ?? null,
    model_name: item.model_name ?? null,
    score,
    reasons,
  };
}

/**
 * @param {ReturnType<typeof buildCatalogIndex>} index
 * @param {{ manufacturer?: string, model?: string, reference?: string, dorsal?: string }} fields
 * @returns {{ confidence: 'high'|'review'|'none', candidates: object[] }}
 */
function matchVehicle(index, fields) {
  const ref = compact(cleanReference(fields.reference));
  const brand = compact(fields.manufacturer);
  const refMatches = collectReferenceMatches(index, ref, fields.model);

  let model = text(fields.model);
  if (!ref && refMatches.size) {
    const codes = new Set(referencesInName(index, model));
    model = model.split(/\s+/).filter((word) => !codes.has(compact(word))).join(' ');
  }
  const rawTokens = nameTokens(model);
  const isCarMake = index.carMakes.has(brand) && !index.brands.has(brand);
  for (const t of nameTokens(fields.manufacturer)) {
    if (isCarMake) rawTokens.add(t);
    else rawTokens.delete(t);
  }
  const vehicle = {
    ref,
    brand,
    dorsal: extractDorsal(fields.model, fields.dorsal),
    tokens: new Set([...rawTokens].map((t) => resolveToken(index, t))),
  };

  const pool = new Set([...refMatches.keys(), ...collectNameMatches(index, vehicle.tokens, brand)]);
  const ranked = [...pool]
    .map((entry) => scoreEntry(index, entry, vehicle, refMatches.get(entry)))
    .filter((c) => c.score >= REVIEW_SCORE)
    .sort((a, b) => b.score - a.score || a.entry.ref.localeCompare(b.entry.ref));

  if (!ranked.length) return { confidence: 'none', candidates: [] };
  const [best, second] = ranked;
  const clear = !second || best.score - second.score >= HIGH_MARGIN;
  const confidence = best.score >= HIGH_SCORE && best.trustworthy && clear ? 'high' : 'review';
  return { confidence, candidates: ranked.slice(0, MAX_CANDIDATES).map(toCandidate) };
}

function mostFrequent(counts) {
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([v]) => v);
}

function countValue(counts, value) {
  if (value) counts.set(value, (counts.get(value) || 0) + 1);
}

/** Junta los vehículos iguales: misma marca y referencia o, sin referencia, misma marca y nombre. */
function groupVehicles(vehicles) {
  const groups = new Map();
  for (const row of vehicles) {
    let model = text(row.model);
    let reference = cleanReference(row.reference);
    const missingReference = !reference;
    if (detectSwappedVehicleFields({ model, reference })) [model, reference] = [reference, model];
    const refKey = compact(reference) || reference;
    const nameKey = `${normalizeIdentityText(model)}#${extractDorsal(model, row.dorsal)}`;
    const key = JSON.stringify([
      compact(row.manufacturer),
      refKey ? 'ref' : 'name',
      refKey || nameKey,
    ]);
    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        missing_reference: missingReference,
        references: new Map(),
        manufacturers: new Map(),
        models: new Map(),
        dorsals: new Map(),
        users: new Map(),
        vehicles: [],
      };
      groups.set(key, group);
    }
    countValue(group.references, reference);
    countValue(group.manufacturers, text(row.manufacturer));
    countValue(group.models, model);
    countValue(group.dorsals, text(row.dorsal));
    if (row.user_id && !group.users.has(row.user_id)) group.users.set(row.user_id, group.users.size + 1);
    group.vehicles.push({
      id: row.id,
      model: model || null,
      reference: reference || null,
      dorsal: text(row.dorsal) || null,
      owner: group.users.get(row.user_id) ?? null,
    });
  }

  return [...groups.values()].map((g) => {
    const models = mostFrequent(g.models);
    return {
      key: g.key,
      missing_reference: g.missing_reference,
      reference: mostFrequent(g.references)[0] ?? null,
      manufacturer: mostFrequent(g.manufacturers)[0] ?? null,
      model: models[0] ?? null,
      other_models: models.slice(1, 6),
      dorsal: g.dorsals.size === 1 ? [...g.dorsals.keys()][0] : null,
      user_count: g.users.size,
      vehicles: g.vehicles,
      vehicle_ids: g.vehicles.map((v) => v.id),
    };
  });
}

/** Búsqueda manual: todas las palabras deben estar en la marca, el nombre o la referencia. */
function searchCatalogIndex(index, query, limit = 20) {
  const words = normalizeIdentityText(query).split(' ').filter(Boolean);
  const whole = words.join('');
  if (whole.length < 2) return [];
  const rank = (entry) => {
    if (entry.ref === whole) return 0;
    if (entry.ref.startsWith(whole)) return 1;
    if (entry.ref.includes(whole)) return 2;
    return words.every((w) => entry.haystack.includes(w) || entry.ref.includes(w)) ? 3 : -1;
  };
  const aliased = new Set([...(index.byAlias.get(whole) || []), ...(index.byEan.get(whole) || [])]);
  return index.entries
    .map((entry) => ({ entry, rank: aliased.has(entry) ? 0 : rank(entry) }))
    .filter((r) => r.rank >= 0)
    .sort((a, b) => a.rank - b.rank || a.entry.haystack.localeCompare(b.entry.haystack))
    .slice(0, limit)
    .map(({ entry }) => toCandidate({ entry, score: null, reasons: [] }));
}

module.exports = {
  SIMILAR_BRANDS,
  TOKEN_SYNONYMS,
  buildCatalogIndex,
  cleanReference,
  compact,
  extractDorsal,
  groupVehicles,
  matchVehicle,
  searchCatalogIndex,
};
