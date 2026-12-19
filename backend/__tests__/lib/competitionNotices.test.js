'use strict';

const {
  buildNoticeEmail,
  sendNoticeEmail,
  notifyResultsPublished,
  competitionUrl,
} = require('../../lib/competitionNotices');

describe('competitionNotices', () => {
  const OLD = { ...process.env };
  afterEach(() => {
    process.env = { ...OLD };
  });

  it('construye el email escapando nombre y competición', () => {
    const { subject, html } = buildNoticeEmail('waitlisted', {
      name: '<Ana>',
      competitionName: 'GP <Invierno>',
      url: 'https://x/competitions/signup/gp',
      position: 3,
      locale: 'es',
    });
    expect(subject).toBe('En lista de espera — GP <Invierno>');
    expect(html).toContain('Hola &lt;Ana&gt;,');
    expect(html).toContain('GP &lt;Invierno&gt;');
    expect(html).toContain('puesto 3');
  });

  it('idiomas sin traducción caen a español', () => {
    expect(buildNoticeEmail('approved', { competitionName: 'GP', url: 'u', locale: 'it-IT' }).subject).toBe(
      'Inscripción aprobada — GP',
    );
    expect(buildNoticeEmail('approved', { competitionName: 'GP', url: 'u', locale: 'en-GB,en;q=0.9' }).subject).toBe(
      'Signup approved — GP',
    );
  });

  it('no envía sin clave de Resend ni con email inválido', async () => {
    delete process.env.RESEND_API_KEY;
    const fetchImpl = jest.fn();
    expect(await sendNoticeEmail('approved', { to: 'a@b.es' }, fetchImpl)).toEqual({ ok: false, skipped: true });
    process.env.RESEND_API_KEY = 'k';
    expect(await sendNoticeEmail('approved', { to: 'no-es-email' }, fetchImpl)).toEqual({ ok: false, skipped: true });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('envía con Resend', async () => {
    process.env.RESEND_API_KEY = 'k';
    const fetchImpl = jest.fn().mockResolvedValue({ ok: true });
    const r = await sendNoticeEmail('results', { to: ' a@b.es ', competitionName: 'GP', url: 'u' }, fetchImpl);
    expect(r.ok).toBe(true);
    const body = JSON.parse(fetchImpl.mock.calls[0][1].body);
    expect(body.to).toEqual(['a@b.es']);
    expect(body.subject).toBe('Resultados publicados — GP');
  });

  it('enlaces a las páginas públicas', () => {
    process.env.FRONTEND_URL = 'https://slotdatabase.es/';
    expect(competitionUrl('gp-1', 'status')).toBe('https://slotdatabase.es/competitions/status/gp-1');
    expect(competitionUrl('gp-1')).toBe('https://slotdatabase.es/competitions/signup/gp-1');
  });

  function fakeClient({ comp, claimed = true, participants = [] }) {
    const calls = { updates: 0 };
    const from = (table) => {
      const q = {
        select: () => q,
        eq: () => q,
        is: () => q,
        update: () => {
          calls.updates += 1;
          return q;
        },
        maybeSingle: () => {
          if (table === 'competitions' && calls.updates > 0) {
            return Promise.resolve({ data: claimed ? { id: comp.id } : null, error: null });
          }
          return Promise.resolve({ data: comp, error: null });
        },
        then: (resolve) => Promise.resolve({ data: participants, error: null }).then(resolve),
      };
      return q;
    };
    return { from, calls };
  }

  it('resultados: una vez por competición y sin repetir emails', async () => {
    process.env.RESEND_API_KEY = 'k';
    const realFetch = global.fetch;
    global.fetch = jest.fn().mockResolvedValue({ ok: true });
    try {
      const client = fakeClient({
        comp: { id: 'c1', name: 'GP', public_slug: 'gp', results_notified_at: null },
        participants: [
          { driver_name: 'Ana', contact_email: 'ana@x.es' },
          { driver_name: 'Ana 2', contact_email: 'ANA@x.es' },
          { driver_name: 'Sin email', contact_email: null },
        ],
      });
      expect(await notifyResultsPublished(client, 'c1')).toEqual({ sent: 1 });
      expect(global.fetch).toHaveBeenCalledTimes(1);

      const already = fakeClient({ comp: { id: 'c1', results_notified_at: '2026-12-19T10:00:00Z' } });
      expect(await notifyResultsPublished(already, 'c1')).toEqual({ sent: 0, skipped: 'already_notified' });
    } finally {
      global.fetch = realFetch;
    }
  });
});
