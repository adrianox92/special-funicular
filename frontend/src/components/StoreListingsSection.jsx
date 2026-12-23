import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../lib/axios';
import { cn } from '../lib/utils';
import { useLocale } from '../hooks/useLocale';
import { offerHref } from '../utils/offerHref';
import { Button } from './ui/button';
import { ExternalLink } from 'lucide-react';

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

function countryLabel(code, names) {
  const key = String(code || '').toUpperCase();
  if (!/^[A-Z]{2}$/.test(key)) return '';
  try {
    return names.of(key) || key;
  } catch {
    return key;
  }
}

/** Por moneda (euros primero) y, dentro de cada una, de menor a mayor precio. */
export function sortOffers(offers) {
  const rank = (offer) => {
    const currency = offer.currency || 'EUR';
    return currency === 'EUR' ? '' : currency;
  };
  return [...offers].sort(
    (a, b) => rank(a).localeCompare(rank(b)) || (a.price ?? Infinity) - (b.price ?? Infinity),
  );
}

/**
 * Dónde comprar: lista discreta, una fila por tienda.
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

  const rows = useMemo(() => sortOffers(offers), [offers]);
  const countryNames = useMemo(
    () => new Intl.DisplayNames([intlLocale], { type: 'region' }),
    [intlLocale],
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
      <ul className="divide-y divide-border border-y border-border">
        {rows.map((offer) => {
          const name = offer.shop_name || t('detail.storesFallbackName');
          const country = countryLabel(offer.country_code, countryNames);
          return (
            <li
              key={offer.id}
              id={`store-offer-${offer.id}`}
              className={cn(
                'flex items-center gap-3 py-2 text-sm',
                highlighted.has(offer.id) && 'rounded-md bg-primary/10 px-2 ring-2 ring-inset ring-primary',
              )}
            >
              <p className="min-w-0 flex-1 break-words">
                {name}
                {country ? <span className="text-muted-foreground"> {country}</span> : null}
              </p>
              <span className="shrink-0 tabular-nums">
                {formatPrice(offer.price, offer.currency, intlLocale) || '—'}
              </span>
              <Button size="sm" variant="ghost" className="shrink-0" asChild>
                <a
                  href={offerHref(offer.short_code)}
                  target="_blank"
                  rel="noopener noreferrer sponsored"
                  aria-label={t('detail.storesViewAria', { name })}
                >
                  {t('detail.storesView')}
                  <ExternalLink aria-hidden />
                </a>
              </Button>
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-muted-foreground">{t('detail.storesNote')}</p>
    </section>
  );
}
