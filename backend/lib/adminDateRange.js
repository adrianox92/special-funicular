/** Periodo de las pantallas de administración: from y to en ISO 8601, como máximo 366 días. */

const MAX_RANGE_MS = 366 * 24 * 60 * 60 * 1000;

function parseIsoDate(s) {
  if (!s || typeof s !== 'string') return null;
  const t = Date.parse(s.trim());
  if (Number.isNaN(t)) return null;
  return new Date(t);
}

/** Intervalo semicerrado [from, to) de la query, o { error }. */
function parseRange(query) {
  const from = parseIsoDate(query.from);
  const to = parseIsoDate(query.to);
  if (!from || !to) return { error: 'Parámetros from y to requeridos (ISO 8601).' };
  if (from.getTime() >= to.getTime()) return { error: 'from debe ser anterior a to.' };
  if (to.getTime() - from.getTime() > MAX_RANGE_MS) {
    return { error: 'El rango máximo permitido es 366 días.' };
  }
  return { p_from: from.toISOString(), p_to: to.toISOString() };
}

module.exports = { parseRange };
