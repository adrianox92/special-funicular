/**
 * Rutas unificadas para el detalle de competición.
 */
export function competitionDetailPath(id, { section = 'setup', tab } = {}) {
  const params = new URLSearchParams();
  if (section && section !== 'setup') params.set('section', section);
  if (tab) params.set('tab', tab);
  const qs = params.toString();
  return `/competitions/${id}${qs ? `?${qs}` : ''}`;
}

/** Secciones del detalle: Preparación, Carrera, Resultados y Ajustes. */
export const COMPETITION_SECTIONS = new Set(['setup', 'race', 'results', 'settings']);

/** Alias antiguos (enlaces ya compartidos). */
const SECTION_ALIASES = { timings: 'race' };

export function resolveCompetitionSection(value) {
  const v = SECTION_ALIASES[value] || value;
  return COMPETITION_SECTIONS.has(v) ? v : 'setup';
}
