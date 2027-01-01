'use strict';

/**
 * Búsqueda de texto libre en el catálogo: referencia, marca y modelo del coche, o
 * fabricante + marca + modelo, en cualquier orden y con erratas leves.
 * Todo en memoria: recibe filas y devuelve ids ordenados por relevancia.
 */

const { normalizeIdentityText } = require('./catalogCarIdentity');
const { SIMILAR_BRANDS, TOKEN_SYNONYMS, compact, extractDorsal } = require('./catalogLinkMatcher');

const MAX_QUERY_LENGTH = 120;
const MAX_TOKENS = 10;
const STOPWORDS = new Set([
  'de', 'del', 'el', 'la', 'los', 'las', 'the', 'of', 'and', 'con', 'with', 'y',
  'ref', 'referencia', 'coche',
]);

const EXACT = 1;
const PREFIX = 0.75;
const TYPO = 0.5;
const INSIDE = 0.4;

const isNumber = (t) => /^\d+$/.test(t);
/** «5», «12»: por sí solos no dicen nada, dependen de la palabra de al lado. */
const isShortNumber = (t) => /^\d{1,2}$/.test(t);
const hasDigit = (t) => /\d/.test(t);

function words(value) {
  return normalizeIdentityText(value).split(' ').filter(Boolean);
}

/** «GT 3» también se encuentra como «gt3», y «911 RSR» como «911rsr». */
function gluedPairs(seq) {
  const out = [];
  for (let i = 0; i + 1 < seq.length; i += 1) {
    const [a, b] = [seq[i], seq[i + 1]];
    if (a.length <= 3 && b.length <= 3 && isNumber(a) !== isNumber(b)) out.push(a + b);
  }
  return out;
}

function withCanonical(list) {
  const out = new Set(list);
  for (const w of list) {
    const canonical = TOKEN_SYNONYMS.get(w);
    if (canonical) out.add(canonical);
  }
  return out;
}

/**
 * @param {{ items: object[], aliases?: object[], brands?: object[] }} rows
 */
function buildSearchIndex({ items = [], aliases = [], brands = [] }) {
  const brandById = new Map(brands.map((b) => [b.id, b.name]));
  const aliasesByItem = new Map();
  for (const alias of aliases) {
    const list = aliasesByItem.get(alias.catalog_item_id);
    if (list) list.push(alias);
    else aliasesByItem.set(alias.catalog_item_id, [alias]);
  }

  const vocabulary = new Set();
  const docs = items.map((item) => {
    const manufacturer = item.manufacturer || brandById.get(item.manufacturer_id) || '';
    const itemAliases = aliasesByItem.get(item.id) || [];
    const seq = words(item.model_name);
    const name = withCanonical([
      ...seq,
      ...gluedPairs(seq),
      ...words(item.car_make),
      ...words(item.car_model),
    ]);
    // «R5 Turbo» sin la marca escrita es un Renault 5.
    if (seq[0] === 'r5') name.add('renault');
    const brandSeq = words(manufacturer);
    const brand = new Set(brandSeq);
    if (brandSeq.length > 1) brand.add(brandSeq.join(''));
    const type = new Set(words(item.vehicle_type));
    for (const set of [name, brand, type]) for (const w of set) vocabulary.add(w);

    const brandKey = brandSeq.join('');
    return {
      item,
      manufacturer,
      seq,
      name,
      brand,
      type,
      similarBrands: new Set(SIMILAR_BRANDS.find((group) => group.includes(brandKey)) || []),
      carModel: compact(item.car_model),
      dorsal: extractDorsal(item.model_name, item.dorsal),
      year: item.commercial_release_year == null ? '' : String(item.commercial_release_year),
      refs: [item.reference, ...itemAliases.map((a) => a.alias_reference)].map(compact).filter(Boolean),
      eans: [item.ean, ...itemAliases.map((a) => a.ean)].map(compact).filter(Boolean),
    };
  });
  return { docs, vocabulary };
}

/** Distancia de edición contando como un solo fallo dos letras cambiadas de orden. */
function editDistance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j += 1) {
      let cost = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        cost = Math.min(cost, before[j - 2] + 1);
      }
      row.push(cost);
      if (cost < best) best = cost;
    }
    if (best > max) return max + 1;
    before = prev;
    prev = row;
  }
  return prev[b.length];
}

function wordQuality(token, word) {
  if (word === token) return EXACT;
  if (token.length === 1) return !isNumber(token) && /^.\d+$/.test(word) && word[0] === token ? PREFIX : 0;
  if (word.startsWith(token)) {
    // «911» vale para «911rsr», pero no para «9110».
    return isNumber(token) && /^\d/.test(word.slice(token.length)) ? 0 : PREFIX;
  }
  return token.length >= 4 && !isNumber(token) && word.includes(token) ? INSIDE : 0;
}

function matchVocabulary(vocabulary, token) {
  const matches = new Map();
  const canonical = TOKEN_SYNONYMS.get(token);
  for (const word of vocabulary) {
    const quality = word === canonical ? EXACT : wordQuality(token, word);
    if (quality) matches.set(word, quality);
  }
  return matches;
}

function matchTypos(vocabulary, token) {
  const max = token.length >= 8 ? 2 : 1;
  let best = max;
  let closest = [];
  for (const word of vocabulary) {
    if (word.length < 4 || hasDigit(word)) continue;
    const distance = editDistance(token, word, best);
    if (distance > best) continue;
    if (distance < best) closest = [];
    best = distance;
    closest.push(word);
  }
  return new Map(closest.map((word) => [word, TYPO]));
}

function parseQuery(index, raw) {
  const text = String(raw ?? '').slice(0, MAX_QUERY_LENGTH);
  const dorsals = [];
  const rest = text.replace(/(?:#|\bdorsal\s+)\s*(\d{1,3})\b/gi, (_, n) => {
    dorsals.push(String(Number(n)));
    return ' ';
  });
  const all = words(rest);
  const useful = all.filter((t) => !STOPWORDS.has(t));
  const tokens = (useful.length ? useful : all).slice(0, MAX_TOKENS).map((text_) => ({
    text: text_,
    matches: matchVocabulary(index.vocabulary, text_),
  }));
  const whole = compact(rest);
  for (const token of tokens) {
    const canBeTypo = token.matches.size === 0 && token.text.length >= 5 && !hasDigit(token.text);
    if (canBeTypo) token.matches = matchTypos(index.vocabulary, token.text);
  }
  return { tokens, dorsals, whole };
}

function bestIn(set, matches) {
  let best = 0;
  for (const word of set) {
    const quality = matches.get(word);
    if (quality > best) best = quality;
  }
  return best;
}

/** @returns {{ exact: boolean, edge: boolean }|null} */
function findInRefs(refs, code) {
  let found = null;
  for (const ref of refs) {
    if (ref === code) return { exact: true, edge: true };
    if (ref.includes(code)) {
      const edge = ref.startsWith(code) || ref.endsWith(code);
      if (!found || (edge && !found.edge)) found = { exact: false, edge };
    }
  }
  return found;
}

/** La consulta entera como referencia o código de barras. 0 si no lo es. */
function wholeReferenceScore(doc, whole) {
  if (whole.length < 2) return 0;
  if (whole.length >= 6 && isNumber(whole)) {
    if (doc.eans.includes(whole)) return 300;
    if (doc.eans.some((ean) => ean.includes(whole))) return 30;
  }
  if (!hasDigit(whole)) {
    return doc.refs.some((ref) => ref.startsWith(whole) && /^\d/.test(ref.slice(whole.length))) ? 2 : 0;
  }
  const hit = findInRefs(doc.refs, whole);
  if (!hit) return 0;
  if (hit.exact) return 300;
  if (whole.length < 3) return 0;
  if (whole.length === 3) return hit.edge ? 4 : 2;
  return hit.edge ? 60 : 30;
}

/** «Renault 5», no «Renault Clio … 5»: el número va pegado a la palabra que lo acompaña. */
function shortNumberIsModel(doc, tokens, i) {
  const number = tokens[i].text;
  if (tokens.length === 1) return doc.name.has(number);
  if (doc.carModel === number) return true;
  const prev = tokens[i - 1];
  const next = tokens[i + 1];
  if (prev && (doc.name.has(prev.text + number))) return true;
  if (doc.seq.includes(`r${number}`) && tokens.some((t) => t.matches.has('renault'))) return true;
  return doc.seq.some((word, at) => word === number && (
    (prev && prev.matches.has(doc.seq[at - 1])) || (next && next.matches.has(doc.seq[at + 1]))
  ));
}

/** @returns {{ score: number, loose: boolean }|null} */
function matchToken(doc, tokens, i) {
  const { text, matches } = tokens[i];

  if (isShortNumber(text)) {
    if (shortNumberIsModel(doc, tokens, i)) return { score: 12, loose: false };
    if (findInRefs(doc.refs, text)?.exact) return { score: 20, loose: false };
    if (doc.dorsal === String(Number(text))) return { score: 6, loose: true };
    if (doc.seq.some((w) => w.startsWith(text))) return { score: 3, loose: true };
    return null;
  }

  let score = Math.max(
    10 * bestIn(doc.name, matches),
    10 * bestIn(doc.brand, matches),
    3 * bestIn(doc.type, matches),
  );
  // «r5» busca también «Renault 5».
  const renault = text.match(/^r(\d{1,2})$/);
  if (renault && doc.seq.some((w, at) => w === renault[1] && doc.seq[at - 1] === 'renault')) {
    score = Math.max(score, 9);
  }
  if (doc.year === text) score = Math.max(score, 4);
  if (hasDigit(text)) {
    const hit = findInRefs(doc.refs, text);
    if (hit?.exact) score = Math.max(score, 100);
    else if (hit && text.length >= 4) score = Math.max(score, hit.edge ? 40 : 20);
    else if (hit && !score) return { score: 3, loose: true };
  }
  if (score) return { score, loose: false };
  if (isNumber(text) && doc.seq.some((w) => w.startsWith(text))) return { score: 3, loose: true };
  if (bestIn(doc.similarBrands, matches)) return { score: 5, loose: true };
  return null;
}

/** «SC 6021» dentro de una frase: dos palabras seguidas que forman la referencia. */
function splitReferenceScore(doc, a, b) {
  const code = a.text + b.text;
  if (code.length < 4 || !hasDigit(code) || (isNumber(a.text) && isNumber(b.text))) return 0;
  const hit = findInRefs(doc.refs, code);
  if (!hit) return 0;
  return hit.exact ? 100 : 30;
}

function scoreDoc(doc, { tokens, dorsals, whole }) {
  let score = dorsals.length ? 0 : wholeReferenceScore(doc, whole);
  const isReference = score > 0;
  let loose = false;
  let missing = 0;

  for (const dorsal of dorsals) {
    if (doc.dorsal === dorsal) score += 12;
    else missing += 1;
  }

  const covered = new Set();
  for (let i = 0; i + 1 < tokens.length; i += 1) {
    const split = splitReferenceScore(doc, tokens[i], tokens[i + 1]);
    if (split) {
      score += split;
      covered.add(i).add(i + 1);
    }
  }
  for (let i = 0; i < tokens.length; i += 1) {
    const match = matchToken(doc, tokens, i);
    if (match) {
      score += match.score;
      if (match.loose && !covered.has(i)) loose = true;
    } else if (!covered.has(i)) {
      missing += 1;
    }
  }
  if (isReference) return { doc, score, loose: false, missing: 0 };

  for (let i = 0; i + 1 < tokens.length; i += 1) {
    const inOrder = doc.seq.some(
      (w, at) => tokens[i].matches.has(w) && doc.seq[at + 1] && tokens[i + 1].matches.has(doc.seq[at + 1]),
    );
    if (inOrder) score += 6;
  }
  if (tokens.some((t) => t.matches.has(doc.seq[0]))) score += 4;
  score += 2 / Math.max(1, doc.seq.length);
  return { doc, score, loose, missing };
}

function compareHits(a, b) {
  return (
    b.score - a.score
    || a.doc.manufacturer.localeCompare(b.doc.manufacturer, 'es')
    || String(a.doc.item.model_name || '').localeCompare(String(b.doc.item.model_name || ''), 'es')
    || String(a.doc.item.reference || '').localeCompare(String(b.doc.item.reference || ''), 'es', { numeric: true })
  );
}

/**
 * Primero las fichas que cumplen todo lo escrito. Solo si no hay ninguna se aceptan
 * coincidencias flojas y, con tres palabras o más, las que fallan en una (`partial`).
 *
 * @param {{ docs: object[], vocabulary: Set<string> }} index
 * @param {unknown} query
 * @param {{ filter?: (doc: object) => boolean }} [options]
 * @returns {{ hits: { doc: object, score: number }[], partial: boolean }}
 */
function searchIndex(index, query, { filter } = {}) {
  const parsed = parseQuery(index, query);
  const conditions = parsed.tokens.length + parsed.dorsals.length;
  if (!conditions) return { hits: [], partial: false };

  const strict = [];
  const loose = [];
  const partial = [];
  for (const doc of index.docs) {
    if (filter && !filter(doc)) continue;
    const hit = scoreDoc(doc, parsed);
    if (hit.missing === 0) (hit.loose ? loose : strict).push(hit);
    else if (hit.missing === 1 && conditions >= 3) partial.push(hit);
  }
  const hits = [strict, loose, partial].find((list) => list.length) || [];
  return { hits: hits.sort(compareHits), partial: hits.length > 0 && hits === partial };
}

module.exports = { buildSearchIndex, editDistance, searchIndex };
