'use strict';

/** Pregunta a un modelo con visión de qué color es el coche de una foto. */

const { askOpenaiJson } = require('./openaiJson');
const { openaiConfigured } = require('./openaiResponses');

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

/** @returns {string|null} el color predominante, o null si la foto no lo deja claro */
function colorFromAnswer(answer) {
  return COLORS.includes(answer?.color) ? answer.color : null;
}

/**
 * @param {{ imageUrl: string, name: string }} photo `imageUrl`: URL https o data URL
 * @returns {Promise<string|null>}
 */
async function detectCarColor({ imageUrl, name }, { env = process.env, ...options } = {}) {
  return colorFromAnswer(await askOpenaiJson({
    model: env.OPENAI_COLOR_MODEL,
    instructions: PROMPT,
    content: [
      { type: 'input_text', text: `Ficha: ${name}` },
      { type: 'input_image', image_url: imageUrl, detail: 'low' },
    ],
    name: 'car_color',
    schema: SCHEMA,
  }, { env, ...options }));
}

module.exports = { colorFromAnswer, colorVisionConfigured: openaiConfigured, detectCarColor };
