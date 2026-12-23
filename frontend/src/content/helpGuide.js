import i18n from '../i18n';
import guideDataEs from './guide-data.json';
import guideDataEn from './guide-data.en.json';
import guideDataDe from './guide-data.de.json';
import guideDataIt from './guide-data.it.json';

/**
 * Contenido del apartado de ayuda (/help). El asistente del backend lee los
 * mismos JSON (backend/lib/helpGuideText.js).
 *
 * Al cambiar una pantalla, revisa su tema en los cuatro idiomas. Los textos
 * entre comillas son etiquetas reales de la interfaz: helpGuide.test.js falla
 * si dejan de existir, si un enlace no tiene ruta o si un idioma se queda atrás.
 */
const GUIDE_BY_LOCALE = {
  es: guideDataEs,
  en: guideDataEn,
  de: guideDataDe,
  it: guideDataIt,
};

/** Temas de la ayuda anterior que se han unido a otros (enlaces /help#perfil). */
const SECTION_ALIASES = { perfil: 'configuracion' };

export function getGuideData(locale) {
  const code = String(locale || i18n.language || 'es').split('-')[0];
  return GUIDE_BY_LOCALE[code] || guideDataEs;
}

export function getPrimerosPasos(locale) {
  return getGuideData(locale).primerosPasos;
}

/** Temas visibles según rol (el de administración, solo para administradores). */
export function visibleHelpSections(isAdmin, locale) {
  return getGuideData(locale).sections.filter((s) => !s.adminOnly || isAdmin);
}

/** Bloques de la portada con sus temas. */
export function getHelpGroups(isAdmin, locale) {
  const sections = visibleHelpSections(isAdmin, locale);
  return getGuideData(locale).groups.map((group) => ({
    ...group,
    sections: sections.filter((s) => s.group === group.id),
  }));
}

export function resolveHelpSectionId(id) {
  return SECTION_ALIASES[id] || id;
}

/** Preguntas destacadas de la portada, en orden: [{ article, section }]. */
export function getPopularArticles(sections, locale) {
  const all = sections.flatMap((section) => section.articles.map((article) => ({ article, section })));
  return getGuideData(locale).popular
    .map((id) => all.find((entry) => entry.article.id === id))
    .filter(Boolean);
}
