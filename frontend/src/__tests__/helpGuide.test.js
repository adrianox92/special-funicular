import fs from 'fs';
import path from 'path';
import es from '../content/guide-data.json';
import en from '../content/guide-data.en.json';
import de from '../content/guide-data.de.json';
import it_ from '../content/guide-data.it.json';
import { getHelpGroups, getPopularArticles, visibleHelpSections } from '../content/helpGuide';
import { searchHelp } from '../utils/helpSearch';

const GUIDES = { es, en, de, it: it_ };
const LOCALES = Object.keys(GUIDES);

/** Ejemplos de búsqueda entre comillas: no son etiquetas de la interfaz. */
const QUOTED_EXAMPLES = new Set(['corona 28 nsr', 'crown 28 nsr']);

const leafStrings = (value) =>
  value && typeof value === 'object' ? Object.values(value).flatMap(leafStrings) : [String(value)];

const normalizeLabel = (label) => label.replace(/\s*\(\{\{.*?\}\}\)/g, '').trim().toLowerCase();

const shapeOf = (guide) => ({
  start: guide.primerosPasos.steps.map((s) => [s.id, s.linkTo]),
  popular: guide.popular,
  groups: guide.groups.map((g) => g.id),
  sections: guide.sections.map((s) => [
    s.id,
    s.group,
    Boolean(s.adminOnly),
    s.linkTo,
    s.articles.map((a) => [a.id, a.steps.length, a.linkTo]),
  ]),
});

describe('contenido de la ayuda', () => {
  test.each(LOCALES)('%s: tiene los mismos temas, preguntas y pasos que el español', (locale) => {
    expect(shapeOf(GUIDES[locale])).toEqual(shapeOf(es));
  });

  test.each(LOCALES)('%s: los textos entre comillas existen en la interfaz', (locale) => {
    const dir = path.join(__dirname, '../i18n/locales', locale);
    const labels = new Set(
      fs.readdirSync(dir)
        .filter((file) => file.endsWith('.json'))
        .flatMap((file) => leafStrings(JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'))))
        .map(normalizeLabel),
    );
    const quoted = leafStrings(GUIDES[locale]).flatMap((text) =>
      [...text.matchAll(/[«“„]([^»”“]+)[»”“]/g)].map((m) => m[1]),
    );
    const missing = [...new Set(quoted)].filter(
      (label) => !QUOTED_EXAMPLES.has(label) && !labels.has(normalizeLabel(label)),
    );
    expect(quoted.length).toBeGreaterThan(50);
    expect(missing).toEqual([]);
  });

  test('todos los enlaces llevan a una ruta de la app', () => {
    const app = fs.readFileSync(path.join(__dirname, '../App.jsx'), 'utf8');
    const routes = new Set([...app.matchAll(/path="([^"]+)"/g)].map((m) => m[1]));
    const links = [
      ...es.primerosPasos.steps.map((s) => s.linkTo),
      ...es.sections.flatMap((s) => [s.linkTo, ...s.articles.map((a) => a.linkTo).filter(Boolean)]),
    ];
    const internal = links.filter((link) => !link.startsWith('https://'));
    expect(internal.filter((link) => !routes.has(link.split('?')[0]))).toEqual([]);
  });

  test('las preguntas no repiten id y las destacadas existen', () => {
    const ids = es.sections.flatMap((s) => s.articles.map((a) => a.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(getPopularArticles(es.sections, 'es')).toHaveLength(es.popular.length);
  });

  test('el tema de administración solo lo ven los administradores', () => {
    const inGroups = (isAdmin) => getHelpGroups(isAdmin, 'es').flatMap((g) => g.sections.map((s) => s.id));
    expect(inGroups(false)).not.toContain('catalogo-admin');
    expect(inGroups(true)).toContain('catalogo-admin');
    expect(inGroups(true).sort()).toEqual(es.sections.map((s) => s.id).sort());
  });
});

describe('buscador de la ayuda', () => {
  const firstId = (query, locale = 'es') => searchHelp(visibleHelpSections(false, locale), query)[0]?.article.id;

  test.each([
    ['importar coches', 'importar-vehiculos'],
    ['¿cómo doy de alta un coche?', 'crear-vehiculo'],
    ['API', 'api-integracion'],
    ['contraseña', 'cambiar-contrasena'],
    ['contrasena', 'cambiar-contrasena'],
    ['smartrace', 'smartrace'],
    ['penalizacion', 'competicion-tiempos-np-penalizacion'],
    ['tele', 'presentacion-proximo-piloto'],
  ])('«%s» encuentra %s', (query, id) => {
    expect(firstId(query)).toBe(id);
  });

  test('funciona en otros idiomas', () => {
    expect(firstId('change password', 'en')).toBe('cambiar-contrasena');
    expect(firstId('Passwort ändern', 'de')).toBe('cambiar-contrasena');
    expect(firstId('esportare collezione', 'it')).toBe('exportar-vehiculos');
  });

  test('sin coincidencias o sin texto no devuelve nada', () => {
    expect(searchHelp(es.sections, 'zzzz')).toEqual([]);
    expect(searchHelp(es.sections, '  ¿? ')).toEqual([]);
  });
});
