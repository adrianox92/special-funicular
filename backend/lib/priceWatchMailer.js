'use strict';

/**
 * Email de «Lo busco»: un correo por usuario con los coches y tiendas que aún no se le
 * han enviado. Parte de los mismos avisos que la campana (catalog_price_watch_notices)
 * y solo incluye los que siguen cumpliendo al enviar.
 */

const { getEmailCopy, interpolate, normalizeEmailLocale } = require('./emailCopy');
const { displayNameFromAuthUser } = require('./clubMembers');
const { encodeNoticeToken } = require('./noticeToken');
const { rewritePublicCatalogResponse } = require('./publicCatalogImageUrls');
const { isPublicOffer, normalizeCurrency, normalizePrice } = require('./shopOfferSync');

/** user_metadata: solo `false` desactiva el email. */
const EMAIL_PREF_KEY = 'price_watch_email_enabled';
const PAGE_SIZE = 1000;
const ID_CHUNK = 100;
const INTL = { es: 'es-ES', en: 'en-GB', de: 'de-DE', it: 'it-IT' };
const FONT = "font-family:Inter,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;";

function siteBase() {
  return (process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/+$/, '');
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function money(amount, currency, locale) {
  return new Intl.NumberFormat(INTL[locale], { style: 'currency', currency, useGrouping: true })
    .format(amount);
}

function one(embed) {
  return (Array.isArray(embed) ? embed[0] : embed) || null;
}

function carBlock(car, copy, locale) {
  const label = [car.manufacturer, car.reference]
    .filter(Boolean)
    .map((part) => `<span style="white-space:nowrap;">${escapeHtml(part)}</span>`)
    .join(' · ');
  const shops = car.shops.map((shop, index) => `
<tr><td style="border-top:1px solid #e5e5e5;padding:12px 16px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td style="${FONT}"><div style="font-size:15px;color:#171717;">${escapeHtml(shop.name)}</div>
<div style="font-size:17px;font-weight:700;color:#171717;">${escapeHtml(money(shop.price, car.currency, locale))}</div>${index === 0 && car.shops.length > 1 ? `
<div style="font-size:13px;font-weight:600;color:#c40000;">${copy.cheapest}</div>` : ''}</td>
<td align="right" width="126"><a href="${escapeHtml(shop.url)}" style="display:inline-block;${FONT}font-size:14px;font-weight:600;color:#ffffff;background:#171717;border-radius:8px;padding:11px 16px;text-decoration:none;white-space:nowrap;">${copy.cta}</a></td>
</tr></table></td></tr>`).join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e5e5e5;border-radius:10px;border-collapse:separate;margin:0 0 20px;">
<tr><td style="padding:16px 16px 12px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td width="120" valign="top"><img src="${escapeHtml(car.imageUrl)}" width="120" alt="${escapeHtml(car.name)}" style="display:block;width:120px;border-radius:8px;"></td>
<td valign="top" style="padding-left:16px;${FONT}"><div style="font-size:13px;color:#737373;">${label}</div>
<div style="font-size:18px;line-height:1.3;font-weight:700;color:#171717;margin:2px 0 6px;">${escapeHtml(car.name)}</div>
<div style="font-size:14px;color:#525252;">${escapeHtml(interpolate(copy.maxPrice, { price: money(car.maxPrice, car.currency, locale) }))}</div></td>
</tr></table></td></tr>${shops}
</table>`;
}

/**
 * @param {{ name?: string|null, locale?: string, unsubscribeUrl: string, cars: Array<{
 *   name: string, reference?: string, manufacturer?: string, imageUrl: string,
 *   maxPrice: number, currency: string, shops: Array<{ name: string, price: number, url: string }>
 * }> }} input tiendas ordenadas de más barata a más cara
 */
function buildPriceWatchEmail({ name, locale: rawLocale, cars, unsubscribeUrl }) {
  const locale = normalizeEmailLocale(rawLocale);
  const copy = getEmailCopy(locale).priceWatch;
  const base = siteBase();
  const many = cars.length > 1;
  const first = cars[0];
  const cheapest = first.shops[0];
  const vars = {
    count: many ? cars.length : first.shops.length,
    car: first.name,
    shop: cheapest.name,
    price: money(cheapest.price, first.currency, locale),
  };
  const variant = many ? 'many' : (first.shops.length > 1 ? 'oneManyShops' : 'oneShop');
  const greeting = name
    ? interpolate(copy.greetingNamed, { name: String(name).slice(0, 120) })
    : copy.greeting;
  const subject = interpolate(copy.subject[variant], vars).replace(/[\r\n]+/g, ' ');
  const title = interpolate(many ? copy.titleMany : copy.titleOne, vars);
  const intro = `${greeting} ${interpolate(copy.intro[variant], vars)}`;
  const manageUrl = `${base}/vehicles/alerts`;

  const html = `<!DOCTYPE html>
<html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;background:#f5f5f5;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f5;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:12px;">
<tr><td style="padding:24px 24px 0;"><img src="${escapeHtml(base)}/logo-hero-light.png" width="200" alt="Slot Database" style="display:block;"></td></tr>
<tr><td style="padding:20px 24px 4px;${FONT}color:#171717;"><h1 style="font-size:24px;line-height:1.25;margin:0 0 12px;">${escapeHtml(title)}</h1>
<p style="font-size:16px;line-height:1.5;margin:0 0 20px;color:#404040;">${escapeHtml(intro)}</p>
${cars.map((car) => carBlock(car, copy, locale)).join('\n')}
<p style="font-size:14px;line-height:1.5;color:#525252;margin:0 0 24px;">${copy.disclaimer}</p></td></tr>
<tr><td style="border-top:1px solid #e5e5e5;padding:18px 24px 24px;${FONT}font-size:13px;line-height:1.6;color:#737373;">${many ? copy.reasonMany : copy.reasonOne}<br>
<a href="${escapeHtml(manageUrl)}" style="color:#404040;">${copy.manage}</a> &nbsp;·&nbsp; <a href="${escapeHtml(unsubscribeUrl)}" style="color:#404040;">${copy.unsubscribe}</a></td></tr>
</table></td></tr></table></body></html>`;

  const text = [
    title,
    '',
    intro,
    ...cars.flatMap((car) => [
      '',
      [car.name, car.manufacturer, car.reference].filter(Boolean).join(' · '),
      interpolate(copy.maxPrice, { price: money(car.maxPrice, car.currency, locale) }),
      ...car.shops.map((shop) => `- ${shop.name}: ${money(shop.price, car.currency, locale)} ${shop.url}`),
    ]),
    '',
    copy.disclaimer,
    '',
    many ? copy.reasonMany : copy.reasonOne,
    `${copy.manage}: ${manageUrl}`,
    `${copy.unsubscribe}: ${unsubscribeUrl}`,
  ].join('\n');

  return { subject, html, text };
}

async function loadPendingNotices(admin) {
  const rows = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    // eslint-disable-next-line no-await-in-loop
    const { data, error } = await admin
      .from('catalog_price_watch_notices')
      .select('id, user_id, watch_id, offer_id, created_at')
      .is('emailed_at', null)
      .not('watch_id', 'is', null)
      .not('offer_id', 'is', null)
      .order('id', { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data || []));
    if (!data || data.length < PAGE_SIZE) return rows;
  }
}

async function loadById(admin, table, columns, ids) {
  const unique = [...new Set(ids.filter(Boolean))];
  const byId = new Map();
  for (let i = 0; i < unique.length; i += ID_CHUNK) {
    // eslint-disable-next-line no-await-in-loop
    const { data, error } = await admin.from(table).select(columns).in('id', unique.slice(i, i + ID_CHUNK));
    if (error) throw new Error(error.message);
    for (const row of data || []) byId.set(row.id, row);
  }
  return byId;
}

/** Coches con sus tiendas para un usuario, a partir de avisos que siguen cumpliendo. */
function groupCars(entries, brands) {
  const base = siteBase();
  const cars = new Map();
  for (const { notice, watch, offer, shop, price } of entries) {
    const item = one(offer.slot_catalog_items);
    let car = cars.get(watch.id);
    if (!car) {
      const image = rewritePublicCatalogResponse({ image_url: item?.image_url || null }).image_url;
      car = {
        name: item?.model_name || item?.reference || '',
        reference: item?.reference || null,
        manufacturer: brands.get(item?.manufacturer_id)?.name || null,
        imageUrl: image || `${base}/catalog-placeholder.png`,
        maxPrice: normalizePrice(watch.max_price),
        currency: normalizeCurrency(watch.currency),
        shops: new Map(),
      };
      cars.set(watch.id, car);
    }
    // Dos avisos de la misma oferta (bajó otra vez de precio) son una sola línea.
    car.shops.set(offer.id, {
      name: shop.name || 'Tienda',
      price,
      url: `${base}/go/${encodeURIComponent(offer.short_code)}?u=${encodeNoticeToken(notice.id)}`,
    });
  }
  return [...cars.values()].map((car) => ({
    ...car,
    shops: [...car.shops.values()].sort((a, b) => a.price - b.price),
  }));
}

async function sendWithResend({ to, subject, html, text, unsubscribeUrl }, fetchImpl) {
  const from = process.env.RESEND_FROM || process.env.CONTACT_FROM || 'Slot Database <onboarding@resend.dev>';
  const res = await fetchImpl('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from, to: [to], subject, html, text, headers: { 'List-Unsubscribe': `<${unsubscribeUrl}>` },
    }),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${await res.text().catch(() => '')}`);
}

/**
 * Marca los avisos antes de enviar para que dos ejecuciones a la vez no repitan el correo.
 * @returns {Promise<Set<string>>} ids que ha marcado esta llamada
 */
async function claimNotices(admin, ids, nowIso) {
  const claimed = new Set();
  for (let i = 0; i < ids.length; i += ID_CHUNK) {
    // eslint-disable-next-line no-await-in-loop
    const { data, error } = await admin
      .from('catalog_price_watch_notices')
      .update({ emailed_at: nowIso })
      .in('id', ids.slice(i, i + ID_CHUNK))
      .is('emailed_at', null)
      .select('id');
    if (error) throw new Error(error.message);
    for (const row of data || []) claimed.add(row.id);
  }
  return claimed;
}

async function releaseNotices(admin, ids) {
  for (let i = 0; i < ids.length; i += ID_CHUNK) {
    // eslint-disable-next-line no-await-in-loop
    const { error } = await admin
      .from('catalog_price_watch_notices')
      .update({ emailed_at: null })
      .in('id', ids.slice(i, i + ID_CHUNK));
    if (error) throw new Error(error.message);
  }
}

/**
 * Envía los avisos pendientes, un correo por usuario.
 * Un aviso que ya no cumple (sin stock, más caro) queda pendiente por si vuelve a cumplir.
 * @returns {Promise<{ sent: number, muted: number, errors: number, skipped?: string }>}
 */
async function sendPriceWatchEmails(admin, { now = new Date(), fetchImpl = globalThis.fetch, pauseMs = 600 } = {}) {
  const summary = { sent: 0, muted: 0, errors: 0 };
  if (!process.env.RESEND_API_KEY) return { ...summary, skipped: 'no_resend_key' };

  const notices = await loadPendingNotices(admin);
  if (!notices.length) return summary;

  const watches = await loadById(
    admin, 'catalog_price_watches', 'id, max_price, currency', notices.map((n) => n.watch_id),
  );
  const offers = await loadById(
    admin,
    'catalog_shop_offers',
    'id, price, currency, in_stock, short_code, last_checked_at, catalog_shops(name, active), slot_catalog_items(reference, model_name, manufacturer_id, image_url)',
    notices.map((n) => n.offer_id),
  );

  const byUser = new Map();
  for (const notice of notices) {
    const watch = watches.get(notice.watch_id);
    const offer = offers.get(notice.offer_id);
    const shop = one(offer?.catalog_shops);
    const price = normalizePrice(offer?.price);
    if (!watch || !offer?.short_code || price == null) continue;
    if (!isPublicOffer(offer, shop, now)) continue;
    if (normalizeCurrency(offer.currency) !== normalizeCurrency(watch.currency)) continue;
    if (price > normalizePrice(watch.max_price)) continue;
    if (!byUser.has(notice.user_id)) byUser.set(notice.user_id, []);
    byUser.get(notice.user_id).push({ notice, watch, offer, shop, price });
  }
  if (!byUser.size) return summary;

  const brands = await loadById(
    admin, 'slot_catalog_brands', 'id, name',
    [...byUser.values()].flat().map((entry) => one(entry.offer.slot_catalog_items)?.manufacturer_id),
  );

  for (const [userId, pending] of byUser) {
    let claimed = new Set();
    try {
      // eslint-disable-next-line no-await-in-loop
      const { data, error } = await admin.auth.admin.getUserById(userId);
      if (error || !data?.user) throw new Error(error?.message || 'usuario no encontrado');
      const { user } = data;
      const muted = !user.email || user.user_metadata?.[EMAIL_PREF_KEY] === false;

      // eslint-disable-next-line no-await-in-loop
      claimed = await claimNotices(admin, pending.map((entry) => entry.notice.id), now.toISOString());
      const entries = pending.filter((entry) => claimed.has(entry.notice.id));
      if (!entries.length) continue;
      if (muted) {
        summary.muted += 1;
        continue;
      }

      const unsubscribeUrl = `${siteBase()}/baja-lo-busco?u=${encodeNoticeToken(entries[0].notice.id)}`;
      const email = buildPriceWatchEmail({
        name: displayNameFromAuthUser(user),
        locale: user.user_metadata?.locale,
        cars: groupCars(entries, brands),
        unsubscribeUrl,
      });
      // eslint-disable-next-line no-await-in-loop
      await sendWithResend({ to: user.email, ...email, unsubscribeUrl }, fetchImpl);
      summary.sent += 1;
    } catch (err) {
      summary.errors += 1;
      console.error('[price-watch-email]', err.message);
      if (claimed.size) {
        // eslint-disable-next-line no-await-in-loop
        await releaseNotices(admin, [...claimed]).catch((releaseError) => {
          console.error('[price-watch-email] no se pudo liberar el aviso:', releaseError.message);
        });
      }
    }
    // Resend limita las peticiones por segundo.
    // eslint-disable-next-line no-await-in-loop
    if (pauseMs > 0) await new Promise((resolve) => { setTimeout(resolve, pauseMs); });
  }
  return summary;
}

module.exports = { EMAIL_PREF_KEY, buildPriceWatchEmail, sendPriceWatchEmails };
