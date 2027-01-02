'use strict';

/** Pregunta a OpenAI con respuesta estructurada, con reintentos y errores en español. */

const { outputText, requestOpenai } = require('./openaiResponses');

const RETRY_WAITS_MS = [2000, 10000];
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** `fatal`: fallará igual con cualquier otra petición (clave, saldo o modelo). */
function openaiError(message, { fatal = false, retryAfterMs = null, retryable = false } = {}) {
  return Object.assign(new Error(message), { fatal, retryAfterMs, retryable });
}

async function errorFromResponse(res) {
  const body = await res.json().catch(() => null);
  const code = body?.error?.code || body?.error?.type || '';
  const detail = body?.error?.message || `HTTP ${res.status}`;
  if (code === 'insufficient_quota') return openaiError('La cuenta de OpenAI no tiene saldo', { fatal: true });
  if (res.status === 401 || res.status === 403) {
    return openaiError('OpenAI no acepta la clave OPENAI_API_KEY', { fatal: true });
  }
  if (res.status === 404) return openaiError(`OpenAI: ${detail}`, { fatal: true });
  const seconds = Number(res.headers?.get?.('retry-after'));
  return openaiError(`OpenAI: ${detail}`, {
    retryable: res.status === 429 || res.status >= 500,
    retryAfterMs: seconds > 0 ? Math.min(seconds, 60) * 1000 : null,
  });
}

async function askOnce(body, options) {
  let res;
  try {
    res = await requestOpenai(body, options);
  } catch (e) {
    throw openaiError(`OpenAI no responde (${e.message})`, { retryable: true });
  }
  if (!res.ok) throw await errorFromResponse(res);
  try {
    return JSON.parse(outputText(await res.json()));
  } catch {
    throw openaiError('OpenAI no ha devuelto una respuesta válida');
  }
}

/**
 * @param {{ model?: string, instructions: string, content: object[], name: string, schema: object }} question
 * @returns {Promise<object>} la respuesta, con la forma de `schema`
 */
async function askOpenaiJson(
  { content, name, schema, ...rest },
  { fetchImpl = fetch, env = process.env, sleep = wait } = {},
) {
  const body = {
    ...rest,
    input: [{ role: 'user', content }],
    text: { format: { type: 'json_schema', name, strict: true, schema } },
  };
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await askOnce(body, { fetchImpl, env });
    } catch (e) {
      if (!e.retryable || attempt >= RETRY_WAITS_MS.length) throw e;
      await sleep(e.retryAfterMs || RETRY_WAITS_MS[attempt]);
    }
  }
}

module.exports = { askOpenaiJson };
