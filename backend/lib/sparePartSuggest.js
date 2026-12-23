/** Sugerencias del catálogo de recambios para el alta de inventario. */
const { partType, plain } = require('./sparePartParse');
const { normalizeCode } = require('./shopAdapters/productParse');
const { isMissingTable } = require('./sparePartsSync');

const SELECT = 'id, reference_code, reference, name, brand, category, teeth, rpm, size, search_text';
const MAX_WORDS = 6;
const MAX_QUERY_LENGTH = 100;
const MAX_CANDIDATES = 200;
const MAX_SUGGESTIONS = 8;
/** «corona de 28 para nsr»: no aportan nada a la búsqueda. */
const STOP_WORDS = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'para', 'con', 'the', 'for', 'fur', 'per']);

/** «piñones» tiene que encontrar «piñón». Las referencias, que llevan números, no se tocan. */
function stem(word) {
  if (word.length < 5 || /\d/.test(word)) return word;
  return word.replace(/(?:(?<=[lnr])es|s)$/, '');
}

/** Solo letras y números, así que se puede meter en un ilike sin escapar. */
function searchWords(query) {
  const list = plain(String(query || '').slice(0, MAX_QUERY_LENGTH)).split(/[^a-z0-9]+/).filter(Boolean);
  const useful = list.filter((word) => !STOP_WORDS.has(word));
  return [...new Set(useful.map(stem))].slice(0, MAX_WORDS);
}

function score(part, words, code, type) {
  let points = 0;
  // «motor scaleauto» busca motores, no un chasis que nombra el soporte motor.
  if (type && part.category === type) points += 15;
  if (part.brand && code.includes(normalizeCode(part.brand))) points += 15;
  if (part.reference_code === code || normalizeCode(part.reference) === code) points += 100;
  else if (code.length >= 3 && part.reference_code.startsWith(code)) points += 40;
  const whole = new Set(part.search_text.split(' '));
  const name = plain(part.name);
  for (const word of words) {
    if (whole.has(word)) points += 5;
    if (name.includes(word)) points += 2;
  }
  return points;
}

async function suggestSpareParts(supabase, query) {
  const words = searchWords(query);
  if (words.join('').length < 2) return [];

  let request = supabase.from('spare_part_catalog').select(SELECT);
  for (const word of words) request = request.ilike('search_text', `%${word}%`);
  const { data, error } = await request.order('reference_code').limit(MAX_CANDIDATES);
  if (isMissingTable(error)) return [];
  if (error) throw new Error(error.message);

  const code = normalizeCode(query);
  const type = partType(query);
  return (data || [])
    .map((part) => ({ part, points: score(part, words, code, type) }))
    .sort((a, b) => b.points - a.points || a.part.name.localeCompare(b.part.name))
    .slice(0, MAX_SUGGESTIONS)
    .map(({ part }) => ({
      id: part.id,
      reference: part.reference,
      name: part.name,
      brand: part.brand,
      category: part.category,
      teeth: part.teeth,
      rpm: part.rpm,
      size: part.size,
    }));
}

module.exports = { suggestSpareParts, searchWords };
