/** Utilidades de presentación para la integración SmartRace. */

export function formatLapMs(ms) {
  if (ms == null || !Number.isFinite(Number(ms))) return '—';
  const total = Number(ms) / 1000;
  const mins = Math.floor(total / 60);
  const secs = total - mins * 60;
  if (mins > 0) return `${mins}:${secs.toFixed(3).padStart(6, '0')}`;
  return `${secs.toFixed(3)} s`;
}

export function vehicleLabel(v) {
  if (!v) return '';
  return `${v.manufacturer ?? ''} ${v.model ?? ''}`.trim() || String(v.id);
}

/** race → carrera, qualifying → clasificación, resto → entrenamiento */
export function sessionTypeKey(type) {
  const t = String(type || '').toLowerCase();
  if (t === 'race') return 'race';
  if (t === 'qualifying') return 'qualifying';
  return 'training';
}

export function formatDateTime(iso, locale) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
}
