const { buildHelpGuidePlainText } = require('../lib/helpGuideText');

const GUIDES = {
  es: require('../../frontend/src/content/guide-data.json'),
  en: require('../../frontend/src/content/guide-data.en.json'),
  de: require('../../frontend/src/content/guide-data.de.json'),
  it: require('../../frontend/src/content/guide-data.it.json'),
};

describe('buildHelpGuidePlainText', () => {
  test.each(Object.keys(GUIDES))('%s: incluye todas las preguntas con sus pasos', (locale) => {
    const guide = GUIDES[locale];
    const text = buildHelpGuidePlainText(guide, { includeAdminSections: true, locale });
    guide.sections.forEach((section) =>
      section.articles.forEach((article) => {
        expect(text).toContain(article.question);
        article.steps.forEach((step) => expect(text).toContain(step));
      }),
    );
    expect(text).not.toContain('undefined');
  });

  test('sin permiso de administrador no incluye el tema de administración', () => {
    const admin = GUIDES.es.sections.find((s) => s.adminOnly);
    expect(buildHelpGuidePlainText(GUIDES.es)).not.toContain(admin.articles[0].question);
  });
});
