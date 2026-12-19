/**
 * Fecha y hora del evento de una competición, en el idioma de la interfaz.
 * event_date es un día (AAAA-MM-DD) sin zona horaria: se interpreta como fecha local.
 * @param {{ event_date?: string|null, start_time?: string|null }} competition
 * @param {string} [locale]
 * @returns {string|null}
 */
export function formatCompetitionEventDate(competition, locale) {
  const ymd = String(competition?.event_date || '').slice(0, 10);
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const date = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const dateLabel = date.toLocaleDateString(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const time = String(competition?.start_time || '').slice(0, 5);
  return /^\d{2}:\d{2}$/.test(time) ? `${dateLabel} · ${time}` : dateLabel;
}

/** true si la competición tiene fecha de evento o lugar que mostrar. */
export function hasCompetitionEventInfo(competition) {
  return Boolean(competition?.event_date || competition?.location);
}
