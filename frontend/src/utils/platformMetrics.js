/** Periodos, comparaciones y formatos de /admin/dashboard. */

export const PERIODS = [
  { value: '7d', label: 'Últimos 7 días', days: 7 },
  { value: '30d', label: 'Últimos 30 días', days: 30 },
  { value: '90d', label: 'Últimos 90 días', days: 91 },
  { value: '12m', label: 'Últimos 12 meses', months: 12 },
  { value: 'custom', label: 'Personalizado…' },
];

function parseDay(value) {
  const [y, m, d] = String(value || '').split('-').map(Number);
  return y && m && d ? new Date(y, m - 1, d) : null;
}

/** YYYY-MM-DD en hora local. */
export function toDayInput(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Rango [from, to) que empieza a medianoche, para que ningún día salga a medias. null si no es válido. */
export function periodRange(period, custom = {}, now = new Date()) {
  if (period === 'custom') {
    const from = parseDay(custom.from);
    const last = parseDay(custom.to);
    if (!from || !last || from > last || from > now) return null;
    const end = new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1);
    const to = end < now ? end : now;
    return { from, to };
  }
  const preset = PERIODS.find((p) => p.value === period) || PERIODS[0];
  const from = preset.months
    ? new Date(now.getFullYear(), now.getMonth() - preset.months + 1, 1)
    : new Date(now.getFullYear(), now.getMonth(), now.getDate() - preset.days + 1);
  return { from, to: now };
}

export function formatNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n.toLocaleString('es-ES') : '—';
}

export function percent(part, total) {
  return Number(total) > 0 ? (100 * Number(part)) / Number(total) : 0;
}

export function formatPercent(value) {
  return `${Number(value).toLocaleString('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;
}

/** Diferencia con el periodo anterior. Con menos de 10 de base, el porcentaje engaña: se da en unidades. */
export function describeChange({ current = 0, previous = 0 } = {}) {
  const diff = current - previous;
  const direction = Math.sign(diff);
  if (!diff) return { direction, text: 'Igual' };
  const sign = diff > 0 ? '+' : '−';
  const amount =
    previous >= 10
      ? `${Math.round(Math.abs(percent(diff, previous))).toLocaleString('es-ES')} %`
      : formatNumber(Math.abs(diff));
  return { direction, text: `${sign}${amount}` };
}

/** Etiqueta de un punto de la serie. `day` es YYYY-MM-DD, sin zona horaria. */
export function formatBucket(day, bucket, { long = false } = {}) {
  const date = parseDay(day);
  if (!date) return '';
  if (bucket === 'month') {
    return date.toLocaleDateString('es-ES', { month: long ? 'long' : 'short', year: long ? 'numeric' : '2-digit' });
  }
  const text = date.toLocaleDateString('es-ES', { day: 'numeric', month: long ? 'long' : 'short' });
  return long && bucket === 'week' ? `Semana del ${text}` : text;
}

export function formatDateTime(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
