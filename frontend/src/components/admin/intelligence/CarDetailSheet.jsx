import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import { ExternalLink } from 'lucide-react';
import api from '../../../lib/axios';
import { offerClickProps } from '../../../lib/offerClick';
import { offerHref } from '../../../utils/offerHref';
import { formatBucket, formatNumber } from '../../../utils/platformMetrics';
import { formatMoney, plural } from '../../../utils/slotIntelligence';
import CatalogListingImage from '../../CatalogListingImage';
import { Alert, AlertDescription } from '../../ui/alert';
import { Badge } from '../../ui/badge';
import { Button } from '../../ui/button';
import { ChartContainer, ChartTooltip, ChartTooltipContent } from '../../ui/chart';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '../../ui/sheet';
import { Skeleton } from '../../ui/skeleton';
import PriceGap from './PriceGap';

function Figure({ label, value, children }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd>
        <span className="block text-lg font-semibold tabular-nums">{value}</span>
        <span className="block text-xs text-muted-foreground">{children}</span>
      </dd>
    </div>
  );
}

function CarDetail({ detail }) {
  const { car, offers, months, clicks } = detail;
  return (
    <>
      {car.image_url && (
        <div className="overflow-hidden rounded-md border bg-white">
          <CatalogListingImage imageUrl={car.image_url} sizes="400px" className="mx-auto max-h-48 object-contain" />
        </div>
      )}
      <dl className="grid grid-cols-2 gap-4">
        <Figure label="Dueños" value={formatNumber(car.owners)}>
          +{formatNumber(car.new_owners)} en el periodo, antes +{formatNumber(car.prev_new_owners)}
        </Figure>
        <Figure label="Lo buscan" value={formatNumber(car.seekers)}>
          {car.seek_max == null ? 'Nadie lo tiene en «Lo busco»' : `Pagarían hasta ${formatMoney(car.seek_max)}`}
        </Figure>
        <Figure label="Pagado" value={formatMoney(car.paid_median)}>
          {car.paid_n > 1
            ? `La mitad, entre ${formatMoney(car.paid_p25)} y ${formatMoney(car.paid_p75)}. ${formatNumber(car.paid_n)} precios`
            : plural(car.paid_n, 'precio', 'precios')}
        </Figure>
        <Figure label="En tienda, desde" value={formatMoney(car.shop_min)}>
          {plural(car.shops, 'tienda', 'tiendas')} · {plural(clicks, 'clic', 'clics')} en el periodo
          <PriceGap value={car.price_gap_pct} />
        </Figure>
      </dl>

      <section className="space-y-2">
        <h3 className="text-sm font-medium">Dueños nuevos por mes</h3>
        {months.every((m) => !m.new_owners) ? (
          <p className="text-sm text-muted-foreground">Ninguno en el último año.</p>
        ) : (
          <ChartContainer
            config={{ new_owners: { label: 'Dueños nuevos', color: 'var(--chart-1)' } }}
            className="aspect-auto h-36 w-full"
            role="img"
            aria-label={`Dueños nuevos por mes. ${months.map((m) => `${formatBucket(m.date, 'month')}: ${m.new_owners}`).join('; ')}`}
          >
            <BarChart data={months} margin={{ left: 0, right: 0, top: 4, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis
                dataKey="date"
                tickLine={false}
                axisLine={false}
                minTickGap={16}
                tickFormatter={(day) => formatBucket(day, 'month')}
              />
              <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={24} />
              <ChartTooltip
                content={
                  <ChartTooltipContent
                    labelFormatter={(_, payload) => formatBucket(payload?.[0]?.payload?.date, 'month', { long: true })}
                  />
                }
              />
              <Bar dataKey="new_owners" fill="var(--color-new_owners)" radius={[4, 4, 0, 0]} maxBarSize={20} isAnimationActive={false} />
            </BarChart>
          </ChartContainer>
        )}
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-medium">Ofertas en stock</h3>
        {offers.length === 0 ? (
          <p className="text-sm text-muted-foreground">Ninguna tienda conectada lo tiene ahora.</p>
        ) : (
          <ul className="divide-y">
            {offers.map((offer) => (
              <li key={offer.offer_id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <a
                  href={offerHref(offer.short_code)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 underline-offset-4 hover:underline"
                  {...offerClickProps}
                >
                  {offer.shop_name}
                  <ExternalLink className="size-3.5" aria-hidden />
                </a>
                <span className="font-medium tabular-nums">{formatMoney(offer.price, offer.currency)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Button asChild variant="outline" className="w-full">
        <Link to={`/catalogo/${car.catalog_item_id}`}>Ver ficha pública</Link>
      </Button>
    </>
  );
}

/** Panel lateral con todo lo que se sabe de un coche. Se abre con `carId`. */
export default function CarDetailSheet({ carId, range, onClose }) {
  const [state, setState] = useState({ detail: null, error: null });

  useEffect(() => {
    if (!carId || !range) return undefined;
    let cancelled = false;
    setState({ detail: null, error: null });
    api
      .get(`/admin/slot-intelligence/cars/${carId}`, {
        params: { from: range.from.toISOString(), to: range.to.toISOString() },
      })
      .then(({ data }) => {
        if (!cancelled) setState({ detail: data, error: null });
      })
      .catch((err) => {
        if (!cancelled) {
          setState({ detail: null, error: err.response?.data?.error || 'No se ha podido cargar el coche' });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [carId, range]);

  const { detail, error } = state;
  const car = detail?.car;
  return (
    <Sheet open={Boolean(carId)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full space-y-6 sm:max-w-md">
        <SheetHeader className="pr-8 text-left">
          <SheetTitle>{car ? car.model_name || car.reference : 'Detalle del coche'}</SheetTitle>
          <SheetDescription>
            {car ? `${car.brand_name} · ${car.reference}` : error ? 'Sin datos' : 'Cargando…'}
          </SheetDescription>
          {car?.discontinued && (
            <Badge variant="secondary" className="w-fit">
              Descatalogado
            </Badge>
          )}
        </SheetHeader>
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {!detail && !error && <Skeleton className="h-96 w-full" />}
        {car && <CarDetail detail={detail} />}
      </SheetContent>
    </Sheet>
  );
}
