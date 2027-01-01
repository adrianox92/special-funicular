'use strict';

/** Pregunta a un modelo con visión de qué color es el coche de una foto. */

const OPENAI_URL = 'https://api.openai.com/v1/responses';
const DEFAULT_MODEL = 'gpt-6-luna';
const TIMEOUT_MS = 45 * 1000;
const RETRY_WAITS_MS = [2000, 10000];

const COLORS = [
  'Blanco', 'Negro', 'Gris', 'Plata', 'Rojo', 'Granate', 'Naranja', 'Amarillo', 'Dorado', 'Verde',
  'Turquesa', 'Azul claro', 'Azul', 'Morado', 'Rosa', 'Marrón', 'Beige',
];

const PROMPT = `Eres el documentalista de un catálogo de coches de slot (miniaturas a escala).
Mira la foto e indica el color predominante de la carrocería del coche.

- "color": un único color de la lista, el que más superficie de carrocería ocupa en la foto. Si el coche lleva varios colores, elige solo el predominante; si dos ocupan lo mismo, el color base sobre el que va la decoración.
- No cuentes dorsales, patrocinadores, logotipos, cristales, llantas, neumáticos, pilotos, faros, peana, caja ni fondo.
- Ten en cuenta la luz: un coche blanco en sombra sigue siendo blanco, y un reflejo no es un color.
- Pon null si no hay coche, si solo se ve la caja, un logotipo, un dibujo o un chasis, si la foto es en blanco y negro o si aparecen varios coches de colores distintos.

El nombre de la ficha solo sirve para saber qué coche es. Decide el color por la foto, nunca por el nombre.`;

const SCHEMA = {
  type: 'object',
  properties: { color: { type: ['string', 'null'], enum: [...COLORS, null] } },
  required: ['color'],
  additionalProperties: false,
};

function colorVisionConfigured(env = process.env) {
  return Boolean(env.OPENAI_API_KEY?.trim());
}

/** `fatal`: fallará igual con cualquier otra foto (clave, saldo o modelo). */
function visionError(message, { fatal = false, retryAfterMs = null, retryable = false } = {}) {
  return Object.assign(new Error(message), { fatal, retryAfterMs, retryable });
}

async function errorFromResponse(res) {
  const body = await res.json().catch(() => null);
  const code = body?.error?.code || body?.error?.type || '';
  const detail = body?.error?.message || `HTTP ${res.status}`;
  if (code === 'insufficient_quota') return visionError('La cuenta de OpenAI no tiene saldo', { fatal: true });
  if (res.status === 401 || res.status === 403) {
    return visionError('OpenAI no acepta la clave OPENAI_API_KEY', { fatal: true });
  }
  if (res.status === 404) return visionError(`OpenAI: ${detail}`, { fatal: true });
  const seconds = Number(res.headers?.get?.('retry-after'));
  return visionError(`OpenAI: ${detail}`, {
    retryable: res.status === 429 || res.status >= 500,
    retryAfterMs: seconds > 0 ? Math.min(seconds, 60) * 1000 : null,
  });
}

/** @returns {string|null} el color predominante, o null si la foto no lo deja claro */
function colorFromAnswer(answer) {
  return COLORS.includes(answer?.color) ? answer.color : null;
}

function parseResponse(data) {
  const text = (data?.output || [])
    .flatMap((item) => item.content || [])
    .filter((part) => part.type === 'output_text')
    .map((part) => part.text)
    .join('');
  try {
    return colorFromAnswer(JSON.parse(text));
  } catch {
    throw visionError('OpenAI no ha devuelto una respuesta válida');
  }
}

async function askOnce({ imageUrl, name, fetchImpl, env }) {
  let res;
  try {
    res = await fetchImpl(OPENAI_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.OPENAI_API_KEY.trim()}`,
      },
      body: JSON.stringify({
        model: env.OPENAI_COLOR_MODEL || DEFAULT_MODEL,
        store: false,
        reasoning: { effort: 'low' },
        max_output_tokens: 2000,
        instructions: PROMPT,
        input: [{
          role: 'user',
          content: [
            { type: 'input_text', text: `Ficha: ${name}` },
            { type: 'input_image', image_url: imageUrl, detail: 'low' },
          ],
        }],
        text: { format: { type: 'json_schema', name: 'car_color', strict: true, schema: SCHEMA } },
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    throw visionError(`OpenAI no responde (${e.message})`, { retryable: true });
  }
  if (!res.ok) throw await errorFromResponse(res);
  return parseResponse(await res.json());
}

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/**
 * @param {{ imageUrl: string, name: string }} photo `imageUrl`: URL https o data URL
 * @returns {Promise<string|null>}
 */
async function detectCarColor({ imageUrl, name }, { fetchImpl = fetch, env = process.env, sleep = wait } = {}) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await askOnce({ imageUrl, name, fetchImpl, env });
    } catch (e) {
      if (!e.retryable || attempt >= RETRY_WAITS_MS.length) throw e;
      await sleep(e.retryAfterMs || RETRY_WAITS_MS[attempt]);
    }
  }
}

module.exports = { COLORS, colorFromAnswer, colorVisionConfigured, detectCarColor };
