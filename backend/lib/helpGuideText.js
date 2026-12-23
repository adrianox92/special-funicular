/**
 * Construye el texto de contexto para la IA a partir de guide-data*.json,
 * el mismo contenido que muestra /help en el frontend.
 */
const { getHelpCopy } = require('./helpCopy');

/**
 * @param {object} data - guide-data.json
 * @param {{ includeAdminSections?: boolean, locale?: string }} [options]
 */
function buildHelpGuidePlainText(data, options = {}) {
  const { includeAdminSections = false, locale = 'es' } = options;
  if (!data || !data.sections) return '';
  const headers = getHelpCopy(locale).headers;
  const lines = [`# ${headers.guideTitle}`, '', `## ${data.primerosPasos.title}`, data.primerosPasos.intro];
  data.primerosPasos.steps.forEach((step, i) => {
    lines.push(`${i + 1}. ${step.title}: ${step.body}`);
  });

  for (const section of data.sections) {
    if (section.adminOnly && !includeAdminSections) continue;
    lines.push('', `## ${section.title}`, section.description);
    for (const article of section.articles) {
      lines.push('', `### ${article.question}`);
      article.steps.forEach((step, i) => lines.push(`${i + 1}. ${step}`));
      if (article.notes?.length) {
        lines.push(headers.notes);
        article.notes.forEach((note) => lines.push(`- ${note}`));
      }
    }
  }
  return lines.join('\n');
}

module.exports = { buildHelpGuidePlainText };
