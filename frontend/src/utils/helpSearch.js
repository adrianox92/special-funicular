/** Búsqueda local de la ayuda: sin tildes, por palabras y ordenada por relevancia. */

const STOP_WORDS = new Set(
  (
    'a al como con cual cuando de del donde el en es esta hay la las lo los me mi mis para por puedo que se si sin su un una y ' +
    'an and are can do does for how i in is it my of on or the to what where with ' +
    'das dem den der die ein eine einen fur ich im ist kann man mein meine mit und von was wie wo zu ' +
    'che ci come cosa da di dove gli ho i il le mia mio nel posso un uno'
  ).split(' '),
);

const WEIGHTS = { question: 6, keywords: 5, section: 3, body: 1 };

export function normalizeHelpText(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9ß]+/g, ' ')
    .trim();
}

const toWords = (text) => normalizeHelpText(text).split(' ').filter(Boolean);

/** «importar» encuentra «importa» e «importación»; «coches», «coche». */
function matches(word, token) {
  if (word.startsWith(token)) return true;
  if (token.length < 5 || word.length < 4) return false;
  const stem = token.slice(0, Math.max(4, token.length - 2));
  return word.startsWith(stem);
}

/**
 * @param {Array} sections temas con sus `articles`
 * @param {string} query
 * @returns {Array<{ article: object, section: object, score: number }>}
 */
export function searchHelp(sections, query) {
  const words = toWords(query).filter((w) => w.length > 1);
  const meaningful = words.filter((w) => !STOP_WORDS.has(w));
  const tokens = meaningful.length > 0 ? meaningful : words;
  if (tokens.length === 0) return [];

  // Con frases largas basta con que coincida la mayoría de las palabras.
  const needed = tokens.length <= 2 ? tokens.length : Math.ceil(tokens.length * 0.6);

  return sections
    .flatMap((section) =>
      section.articles.map((article) => {
        const fields = {
          question: toWords(article.question),
          keywords: toWords(article.keywords),
          section: toWords(section.title),
          body: toWords([...article.steps, ...(article.notes || [])].join(' ')),
        };
        let score = 0;
        let found = 0;
        tokens.forEach((token) => {
          const best = Object.entries(WEIGHTS).reduce(
            (max, [field, weight]) => (fields[field].some((w) => matches(w, token)) ? Math.max(max, weight) : max),
            0,
          );
          if (best > 0) found += 1;
          score += best;
        });
        return { article, section, score: found >= needed ? score : 0 };
      }),
    )
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);
}
