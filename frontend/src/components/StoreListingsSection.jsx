import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../lib/axios';
import { cn } from '../lib/utils';
import { useLocale } from '../hooks/useLocale';
import { offerHref } from '../utils/offerHref';
import { offerClickProps } from '../lib/offerClick';
import { Button } from './ui/button';
import { BadgeCheck, ExternalLink } from 'lucide-react';

function formatPrice(price, currency, intlLocale) {
  if (price == null) return null;
  try {
    return new Intl.NumberFormat(intlLocale, {
      style: 'currency',
      currency: currency || 'EUR',
      minimumFractionDigits: 2,
    }).format(price);
  } catch {
    return `${price} ${currency || 'EUR'}`;
  }
}

function StoreLogo({ name, src }) {
  const box = 'h-8 w-12 shrink-0 rounded-md border border-border';
  if (src) {
    return <img src={src} alt="" loading="lazy" className={cn(box, 'bg-white object-contain p-0.5')} />;
  }
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? '')
    .join('');
  return (
    <span
      aria-hidden
      className={cn(box, 'flex items-center justify-center bg-muted text-xs font-semibold text-muted-foreground')}
    >
      {initials}
    </span>
  );
}

/** Grupos por país en orden alfabético (sin país, al final); dentro, de menor a mayor precio. */
export function groupOffersByCountry(offers, intlLocale, otherLabel) {
  const names = new Intl.DisplayNames([intlLocale], { type: 'region' });
  const groups = new Map();
  for (const offer of offers) {
    const code = String(offer.country_code || '').toUpperCase();
    const key = /^[A-Z]{2}$/.test(code) ? code : '';
    if (!groups.has(key)) {
      groups.set(key, { code: key || 'other', label: key ? names.of(key) || key : otherLabel, offers: [] });
    }
    groups.get(key).offers.push(offer);
  }
  return [...groups.values()]
    .map((group) => ({
      ...group,
      offers: [...group.offers].sort((x, y) => (x.price ?? Infinity) - (y.price ?? Infinity)),
    }))
    .sort((x, y) => {
      if (x.code === 'other') return 1;
      if (y.code === 'other') return -1;
      return x.label.localeCompare(y.label, intlLocale);
    });
}

/**
 * Dónde comprar: lista discreta por países, una fila por tienda.
 * El enlace es el acortador propio. Sin ofertas en stock no se pinta.
 */
export default function StoreListingsSection({ catalogItemId, highlightOfferIds = [] }) {
  const { t } = useTranslation('catalog');
  const { intlLocale } = useLocale();
  const [offers, setOffers] = useState([]);
  const [loading, setLoading] = useState(true);
  const rootRef = useRef(null);
  const highlightKey = highlightOfferIds.join(',');

  useEffect(() => {
    if (!catalogItemId) {
      setLoading(false);
      return undefined;
    }
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const { data } = await api.get(`/store-listings/catalog/${encodeURIComponent(catalogItemId)}`);
        if (!cancelled) setOffers(Array.isArray(data) ? data : []);
      } catch {
        if (!cancelled) setOffers([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [catalogItemId]);

  const otherLabel = t('detail.storesOtherCountries');
  const groups = useMemo(
    () => groupOffersByCountry(offers, intlLocale, otherLabel),
    [offers, intlLocale, otherLabel],
  );
  const highlighted = useMemo(() => new Set(highlightOfferIds), [highlightOfferIds]);

  useEffect(() => {
    if (!highlightKey || loading || offers.length === 0) return;
    rootRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }, [highlightKey, loading, offers.length]);

  if (loading || offers.length === 0) return null;

  return (
    <section
      id="catalog-store-listings"
      ref={rootRef}
      aria-labelledby="catalog-stores-title"
      className="scroll-mt-20 space-y-2"
    >
      <h2 id="catalog-stores-title" className="text-base font-semibold tracking-tight">
        {t('detail.storesTitle')}
      </h2>
      {groups.map((group) => (
        <section key={group.code} aria-labelledby={`catalog-stores-${group.code}`} className="pt-1">
          <h3 id={`catalog-stores-${group.code}`} className="mb-1 text-xs font-medium text-muted-foreground">
            {group.label}
          </h3>
          <ul className="divide-y divide-border border-y border-border">
            {group.offers.map((offer) => {
              const name = offer.shop_name || t('detail.storesFallbackName');
              return (
                <li
                  key={offer.id}
                  id={`store-offer-${offer.id}`}
                  className={cn(
                    'flex items-center gap-3 py-2 text-sm',
                    highlighted.has(offer.id) && 'rounded-md bg-primary/10 px-2 ring-2 ring-inset ring-primary',
                  )}
                >
                  <StoreLogo name={name} src={offer.logo_url} />
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
                    <p className="min-w-0 break-words">{name}</p>
                    {offer.is_brand_store && (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
                        <BadgeCheck
                          aria-hidden
                          className="size-4 shrink-0 fill-blue-500 text-white [&>path:first-child]:stroke-blue-500"
                        />
                        {t('detail.storesBrandStore')}
                      </span>
                    )}
                  </div>
                  <span className="shrink-0 tabular-nums">
                    {formatPrice(offer.price, offer.currency, intlLocale) || '—'}
                  </span>
                  <Button size="sm" variant="ghost" className="shrink-0" asChild>
                    <a
                      href={offerHref(offer.short_code)}
                      target="_blank"
                      rel="noopener noreferrer sponsored"
                      aria-label={t('detail.storesViewAria', { name })}
                      {...offerClickProps}
                    >
                      {t('detail.storesView')}
                      <ExternalLink aria-hidden />
                    </a>
                  </Button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <p className="text-xs text-muted-foreground">{t('detail.storesNote')}</p>
    </section>
  );
}
