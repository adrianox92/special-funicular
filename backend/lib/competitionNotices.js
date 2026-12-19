'use strict';

/**
 * Avisos por email a pilotos de una competición (Resend):
 *  - inscripción aprobada
 *  - en lista de espera al inscribirse
 *  - resultados publicados al cerrar la competición
 * Nunca lanzan: un fallo de email no debe romper la acción del organizador.
 */

const { getEmailCopy, interpolate } = require('./emailCopy');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function frontendBase() {
  return (process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/+$/, '');
}

function competitionUrl(slug, kind = 'signup') {
  if (!slug) return frontendBase();
  const path = kind === 'status' ? 'status' : 'signup';
  return `${frontendBase()}/competitions/${path}/${encodeURIComponent(slug)}`;
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Construye asunto y HTML de un aviso.
 * @param {'approved'|'waitlisted'|'results'} kind
 */
function buildNoticeEmail(kind, { name, competitionName, url, locale, position }) {
  const copy = getEmailCopy(locale).competitionNotices;
  const tpl = copy[kind];
  const safeComp = escapeHtml(competitionName ? String(competitionName).slice(0, 200) : copy.fallbackCompetition);
  const safeName = name ? escapeHtml(String(name).slice(0, 120)) : '';
  const vars = { competition: safeComp, position: position ?? '—' };
  const greeting = safeName ? interpolate(copy.greetingNamed, { name: safeName }) : copy.greeting;
  const subject = interpolate(tpl.subject, {
    competition: competitionName ? String(competitionName).slice(0, 200) : copy.fallbackCompetition,
  });
  const html = `<!DOCTYPE html>
<html><body style="font-family:system-ui,sans-serif;line-height:1.5;color:#111;">
  <p>${greeting}</p>
  <p>${interpolate(tpl.body, vars)}</p>
  <p><a href="${escapeHtml(url)}">${tpl.cta}</a></p>
  <p style="color:#666;font-size:13px;">${copy.footer}</p>
  <p style="color:#666;font-size:13px;">Slot Database</p>
</body></html>`;
  return { subject, html };
}

/** @returns {Promise<{ ok: boolean, skipped?: boolean }>} */
async function sendNoticeEmail(kind, { to, ...rest }, fetchImpl = globalThis.fetch) {
  try {
    if (!to || !EMAIL_RE.test(String(to).trim())) return { ok: false, skipped: true };
    const key = process.env.RESEND_API_KEY;
    if (!key) {
      console.warn(`[competitionNotices] RESEND_API_KEY no configurado; no se envía aviso ${kind}`);
      return { ok: false, skipped: true };
    }
    const from = process.env.RESEND_FROM || process.env.CONTACT_FROM || 'Slot Database <onboarding@resend.dev>';
    const { subject, html } = buildNoticeEmail(kind, rest);
    const res = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [String(to).trim()], subject, html }),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      console.error(`[competitionNotices] Resend ${kind}:`, res.status, txt);
      return { ok: false };
    }
    return { ok: true };
  } catch (e) {
    console.error(`[competitionNotices] Error enviando ${kind}:`, e.message);
    return { ok: false };
  }
}

function notifySignupApproved({ email, name, competition, locale }) {
  return sendNoticeEmail('approved', {
    to: email,
    name,
    competitionName: competition?.name,
    url: competitionUrl(competition?.public_slug, 'status'),
    locale,
  });
}

function notifyWaitlisted({ email, name, competition, position, locale }) {
  return sendNoticeEmail('waitlisted', {
    to: email,
    name,
    competitionName: competition?.name,
    url: competitionUrl(competition?.public_slug, 'signup'),
    position,
    locale,
  });
}

/**
 * Envía "resultados publicados" a los pilotos con email de contacto, una sola vez por competición.
 * Marca results_notified_at antes de enviar para no repetir si se cierra dos veces a la vez.
 * Si la migración no está aplicada, no hace nada.
 * @returns {Promise<{ sent: number, skipped?: string }>}
 */
async function notifyResultsPublished(client, competitionId, { locale } = {}) {
  try {
    const { data: comp, error: cErr } = await client
      .from('competitions')
      .select('id, name, public_slug, results_notified_at')
      .eq('id', competitionId)
      .maybeSingle();
    if (cErr || !comp) return { sent: 0, skipped: cErr ? 'no_migration' : 'not_found' };
    if (comp.results_notified_at) return { sent: 0, skipped: 'already_notified' };

    const { data: claimed, error: claimErr } = await client
      .from('competitions')
      .update({ results_notified_at: new Date().toISOString() })
      .eq('id', competitionId)
      .is('results_notified_at', null)
      .select('id')
      .maybeSingle();
    if (claimErr || !claimed) return { sent: 0, skipped: 'already_notified' };

    const { data: participants, error: pErr } = await client
      .from('competition_participants')
      .select('driver_name, contact_email')
      .eq('competition_id', competitionId);
    if (pErr) return { sent: 0, skipped: 'no_migration' };

    const seen = new Set();
    let sent = 0;
    for (const p of participants || []) {
      const email = String(p.contact_email || '').trim().toLowerCase();
      if (!email || seen.has(email)) continue;
      seen.add(email);
      const r = await sendNoticeEmail('results', {
        to: email,
        name: p.driver_name,
        competitionName: comp.name,
        url: competitionUrl(comp.public_slug, 'status'),
        locale,
      });
      if (r.ok) sent += 1;
    }
    return { sent };
  } catch (e) {
    console.error('[competitionNotices] resultados:', e.message);
    return { sent: 0, skipped: 'error' };
  }
}

module.exports = {
  buildNoticeEmail,
  sendNoticeEmail,
  notifySignupApproved,
  notifyWaitlisted,
  notifyResultsPublished,
  competitionUrl,
};
