'use strict';

/** Llamada a la API Responses de OpenAI, común al asistente de la ayuda y al color por foto. */

const OPENAI_URL = 'https://api.openai.com/v1/responses';
const DEFAULT_MODEL = 'gpt-6-luna';
const TIMEOUT_MS = 45 * 1000;

function openaiConfigured(env = process.env) {
  return Boolean(env.OPENAI_API_KEY?.trim());
}

/** @returns {Promise<Response>} sin comprobar el estado; falla si OpenAI no contesta a tiempo */
function requestOpenai({ model, ...body }, { fetchImpl = fetch, env = process.env } = {}) {
  return fetchImpl(OPENAI_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.OPENAI_API_KEY.trim()}`,
    },
    body: JSON.stringify({
      model: model || DEFAULT_MODEL,
      store: false,
      // El razonamiento también gasta de max_output_tokens.
      reasoning: { effort: 'low' },
      max_output_tokens: 2000,
      ...body,
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

/** Texto de la respuesta, sin los pasos de razonamiento. */
function outputText(data) {
  return (data?.output || [])
    .flatMap((item) => item.content || [])
    .filter((part) => part.type === 'output_text')
    .map((part) => part.text)
    .join('');
}

module.exports = { openaiConfigured, outputText, requestOpenai };
