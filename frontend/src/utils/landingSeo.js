/** SEO del landing público con soporte multiidioma. */
import i18n from '../i18n';
import {
  DEFAULT_LOCALE,
  SUPPORTED_LOCALES,
  catalogBasePath,
  localizePath,
  toIntlLocale,
  toOgLocale,
  getOgLocaleAlternates,
} from '../i18n/localeUtils';
import { catalogStatsI18nVars } from './catalogStats';

export const LANDING_PAGE_TITLE = 'Slot Database | Catálogo de coches de slot con más de 9.600 referencias';

export const LANDING_PAGE_DESCRIPTION =
  'El catálogo de coches de slot más completo del mercado: más de 9.600 modelos y 7.000 imágenes en 1:32, 1:43 y 1:24. Colección, cronometraje, ligas, clubes y Slot Database Lap Timer.';

function setMeta(attrName, value, isProperty) {
  if (!value) return;
  const attr = isProperty ? 'property' : 'name';
  let el = document.querySelector(`meta[${attr}="${attrName}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, attrName);
    document.head.appendChild(el);
  }
  el.setAttribute('content', value);
}

function removeHreflangLinks() {
  document.querySelectorAll('link[rel="alternate"][hreflang]').forEach((el) => el.remove());
}

function setHreflangAlternates(origin, path = '/') {
  removeHreflangLinks();
  SUPPORTED_LOCALES.forEach((loc) => {
    const link = document.createElement('link');
    link.rel = 'alternate';
    link.hreflang = loc === 'es' ? 'es' : loc;
    link.href = `${origin}${localizePath(loc, path)}`;
    document.head.appendChild(link);
  });
  const xDefault = document.createElement('link');
  xDefault.rel = 'alternate';
  xDefault.hreflang = 'x-default';
  xDefault.href = `${origin}${localizePath(DEFAULT_LOCALE, path)}`;
  document.head.appendChild(xDefault);
}

/**
 * @param {string} [localeOverride]
 * @param {{ references?: number, images?: number }} [catalogStats] totales del catálogo
 */
export function applyLandingPageSeo(localeOverride, catalogStats) {
  const locale = localeOverride || i18n.language || DEFAULT_LOCALE;
  const countVars = catalogStatsI18nVars(catalogStats, locale);
  const title = i18n.t('seo.title', { ns: 'landing', lng: locale, ...countVars });
  const description = i18n.t('seo.description', { ns: 'landing', lng: locale, ...countVars });
  const keywords = i18n.t('seo.keywords', { ns: 'landing', lng: locale });
  const origin =
    (typeof process !== 'undefined' && process.env.REACT_APP_SITE_URL) ||
    (typeof window !== 'undefined' ? window.location.origin : '');
  const canonicalUrl = origin ? `${origin.replace(/\/$/, '')}${localizePath(locale, '/')}` : '';
  const imageUrl = origin ? `${origin.replace(/\/$/, '')}/logo512.png` : '';

  document.title = title;

  setMeta('description', description, false);
  setMeta('keywords', keywords, false);

  setMeta('og:type', 'website', true);
  setMeta('og:locale', toOgLocale(locale), true);
  getOgLocaleAlternates(locale).forEach((alt) => {
    setMeta('og:locale:alternate', alt, true);
  });
  setMeta('og:title', title, true);
  setMeta('og:description', description, true);
  if (canonicalUrl) setMeta('og:url', canonicalUrl, true);
  if (imageUrl) {
    setMeta('og:image', imageUrl, true);
    setMeta('og:image:width', '512', true);
    setMeta('og:image:height', '512', true);
  }

  setMeta('twitter:card', 'summary_large_image', false);
  setMeta('twitter:title', title, false);
  setMeta('twitter:description', description, false);
  if (imageUrl) setMeta('twitter:image', imageUrl, false);

  let linkCanonical = document.querySelector('link[rel="canonical"]');
  if (canonicalUrl) {
    if (!linkCanonical) {
      linkCanonical = document.createElement('link');
      linkCanonical.setAttribute('rel', 'canonical');
      document.head.appendChild(linkCanonical);
    }
    linkCanonical.setAttribute('href', canonicalUrl);
  }

  if (origin) setHreflangAlternates(origin.replace(/\/$/, ''), '/');

  const existing = document.getElementById('landing-jsonld');
  if (existing) existing.remove();

  if (origin) {
    const inLanguage = toIntlLocale(locale);
    const script = document.createElement('script');
    script.id = 'landing-jsonld';
    script.type = 'application/ld+json';
    script.textContent = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: 'Slot Database',
      alternateName: ['Scalextric Collection'],
      url: canonicalUrl || `${origin}/`,
      description,
      inLanguage,
      keywords,
    });
    document.head.appendChild(script);
  }
}

export { catalogBasePath, localizePath };
