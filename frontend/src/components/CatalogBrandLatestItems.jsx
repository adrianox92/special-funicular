import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import PublicCatalogItemCard from './PublicCatalogItemCard';
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
} from './ui/carousel';

const MD_QUERY = '(min-width: 768px)';
const LATEST_MAX = 8;

function readMdUp() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia(MD_QUERY).matches;
}

function useMdUp() {
  const [mdUp, setMdUp] = useState(readMdUp);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    const mq = window.matchMedia(MD_QUERY);
    const onChange = () => setMdUp(mq.matches);
    onChange();
    if (mq.addEventListener) mq.addEventListener('change', onChange);
    else mq.addListener(onChange);
    return () => {
      if (mq.removeEventListener) mq.removeEventListener('change', onChange);
      else mq.removeListener(onChange);
    };
  }, []);

  return mdUp;
}

function readyItems(items) {
  const rows = (Array.isArray(items) ? items : []).filter((row) => row && row.id);
  return rows.slice(0, LATEST_MAX);
}

/**
 * Hasta 8 fichas recién añadidas de la marca del listado.
 * Escritorio: rejilla de 4 columnas. Móvil: carrusel de un ítem, sin loop.
 */
export default function CatalogBrandLatestItems({ items }) {
  const { t } = useTranslation('catalog');
  const mdUp = useMdUp();
  const rows = readyItems(items);
  if (rows.length === 0) return null;

  return (
    <section aria-labelledby="catalog-latest-title" className="space-y-3">
      <h2 id="catalog-latest-title" className="text-xl font-semibold tracking-tight">
        {t('list.latestTitle')}
      </h2>
      {mdUp ? (
        <div
          data-testid="catalog-latest-grid"
          className="grid gap-4 grid-cols-4"
        >
          {rows.map((row) => (
            <PublicCatalogItemCard key={row.id} row={row} descriptiveAlt />
          ))}
        </div>
      ) : (
        <Carousel
          opts={{ loop: false, align: 'start' }}
          aria-label={t('list.latestAria')}
          className="w-full"
        >
          <CarouselContent>
            {rows.map((row) => (
              <CarouselItem key={row.id}>
                <PublicCatalogItemCard row={row} descriptiveAlt />
              </CarouselItem>
            ))}
          </CarouselContent>
          <CarouselPrevious className="left-2 z-10 bg-background shadow-sm" />
          <CarouselNext className="right-2 z-10 bg-background shadow-sm" />
        </Carousel>
      )}
    </section>
  );
}
