jest.mock('@supabase/supabase-js', () => {
  const { mockSupabase } = require('../mocks/supabase');
  return { createClient: jest.fn(() => mockSupabase) };
});

const request = require('supertest');
const app = require('../../server');
const { mockSupabase } = require('../mocks/supabase');

describe('POST /api/help/ask', () => {
  const previousKey = process.env.OPENAI_API_KEY;
  const ask = () => request(app)
    .post('/api/help/ask')
    .set('Authorization', 'Bearer t')
    .send({ question: '¿Cómo añado un coche?', locale: 'es' });

  beforeEach(() => {
    process.env.OPENAI_API_KEY = 'k';
    mockSupabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'u1', email: 'a@b.c' } }, error: null });
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    jest.restoreAllMocks();
    if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousKey;
  });

  test('pregunta al modelo actual con la ayuda como contexto y devuelve el texto', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        output: [
          { type: 'reasoning', summary: [] },
          { type: 'message', content: [{ type: 'output_text', text: ' Pulsa «Añadir». ' }] },
        ],
      }),
    });
    const res = await ask();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ available: true, answer: 'Pulsa «Añadir».' });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body).toMatchObject({ model: 'gpt-6-luna', input: '¿Cómo añado un coche?' });
    expect(body.instructions).toContain('CONTEXTO DE AYUDA');
    expect(body).not.toHaveProperty('temperature');
  });

  test('si OpenAI falla o no contesta nada, responde 502', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({ ok: false, status: 400, text: async () => 'x' });
    expect((await ask()).status).toBe(502);
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ output: [] }) });
    expect((await ask()).status).toBe(502);
  });
});
