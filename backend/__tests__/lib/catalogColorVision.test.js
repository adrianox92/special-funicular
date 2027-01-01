const { colorFromAnswer, detectCarColor } = require('../../lib/catalogColorVision');

const env = { OPENAI_API_KEY: 'k' };
const photo = { imageUrl: 'data:image/webp;base64,AA', name: 'Scalextric Seat 600' };
const reply = (status, body, headers = {}) => ({
  ok: status < 300, status, headers: { get: (k) => headers[k] }, json: async () => body,
});
const answer = (value) => reply(200, {
  output: [
    { type: 'reasoning' },
    { type: 'message', content: [{ type: 'output_text', text: JSON.stringify(value) }] },
  ],
});
const ask = (fetchImpl, sleep = jest.fn()) => detectCarColor(photo, { fetchImpl, env, sleep });

describe('catalogColorVision', () => {
  test('une los colores sin repetir, hasta tres y solo de la lista', () => {
    expect(colorFromAnswer({ clear: true, colors: ['Rojo', 'Rojo', 'Fucsia', 'Negro'] })).toBe('Rojo / Negro');
    expect(colorFromAnswer({ clear: true, colors: ['Rojo', 'Negro', 'Azul', 'Gris'] })).toBe('Rojo / Negro / Azul');
  });

  test('sin color claro no devuelve nada', () => {
    expect(colorFromAnswer({ clear: false, colors: ['Rojo'] })).toBeNull();
    expect(colorFromAnswer({ clear: true, colors: [] })).toBeNull();
  });

  test('envía la foto y lee la respuesta', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(answer({ clear: true, colors: ['Azul claro', 'Naranja'] }));
    await expect(ask(fetchImpl)).resolves.toBe('Azul claro / Naranja');
    const body = JSON.parse(fetchImpl.mock.calls[0][1].body);
    expect(body.input[0].content[1]).toMatchObject({ type: 'input_image', image_url: photo.imageUrl });
  });

  test('espera y reintenta si OpenAI está saturado', async () => {
    const sleep = jest.fn();
    const fetchImpl = jest.fn()
      .mockResolvedValueOnce(reply(429, { error: { code: 'rate_limit_exceeded' } }, { 'retry-after': '7' }))
      .mockResolvedValueOnce(answer({ clear: true, colors: ['Verde'] }));
    await expect(ask(fetchImpl, sleep)).resolves.toBe('Verde');
    expect(sleep).toHaveBeenCalledWith(7000);
  });

  test.each([
    [429, { error: { code: 'insufficient_quota' } }],
    [401, { error: { message: 'bad key' } }],
    [404, { error: { message: 'no model' } }],
  ])('%s sin arreglo: error definitivo, sin reintentos', async (status, body) => {
    const fetchImpl = jest.fn().mockResolvedValue(reply(status, body));
    await expect(ask(fetchImpl)).rejects.toMatchObject({ fatal: true });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  test('una respuesta cortada es un error, no «sin color»', async () => {
    await expect(ask(jest.fn().mockResolvedValue(reply(200, { output: [] })))).rejects.toThrow(/válida/);
  });
});
