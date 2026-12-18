/** Utilidades compartidas por la ficha pública y su pantalla de ajustes. */

export const PROFILE_SECTIONS = [
  'stats',
  'brands',
  'collection',
  'best_times',
  'voltage',
  'upcoming_competitions',
  'palmares',
  'participated',
  'organized',
  'clubs',
  'compare',
];

/** Clave ausente = visible (perfiles anteriores a la configuración por secciones). */
export function resolveSections(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return Object.fromEntries(
    PROFILE_SECTIONS.map((key) => [key, src[key] === undefined || src[key] === null ? true : Boolean(src[key])]),
  );
}

export function initialsFromName(name) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

/** "2027-01-10" → Date local (sin desfase de zona horaria). */
export function parseDateKey(value) {
  const m = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

export function vehicleTitle(v) {
  return [v?.manufacturer, v?.model].filter(Boolean).join(' ');
}
