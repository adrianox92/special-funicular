import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../../lib/axios';
import { Alert, AlertDescription } from '../../ui/alert';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card';
import { Label } from '../../ui/label';
import { Progress } from '../../ui/progress';
import { Skeleton } from '../../ui/skeleton';
import { Switch } from '../../ui/switch';
import { formatNumber, formatPercent, percent } from '../../../utils/platformMetrics';
import CatalogLinkQueue from '../CatalogLinkQueue';
import MetricsBarList from './MetricsBarList';

/** Cobertura, cola de asignación y lo más repetido. Se carga solo al abrir la pestaña. */
export default function MetricsCatalogTab({ range }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [historic, setHistoric] = useState(false);

  const load = useCallback(async () => {
    if (!range) return;
    setError(null);
    try {
      const { data: res } = await api.get('/admin/platform-metrics', {
        params: { from: range.from.toISOString(), to: range.to.toISOString() },
      });
      setData(res);
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'No se pudo cargar la cobertura');
    }
  }, [range]);

  useEffect(() => {
    void load();
  }, [load]);

  const total = data?.vehicles_total ?? 0;
  const linked = data?.vehicles_with_catalog_item_id ?? 0;
  const suffix = historic ? 'all' : 'period';
  const sign = historic ? '' : '+';
  const empty = historic ? 'Ningún coche enlazado al catálogo.' : 'Sin coches enlazados en este periodo.';
  const brands = (data?.[`catalog_brands_${suffix}`] || []).map((b) => ({
    key: b.brand_name,
    label: b.brand_name,
    value: b.vehicle_count,
    text: `${sign}${b.vehicle_count} (${b.user_count})`,
  }));
  const refs = (data?.[`catalog_refs_${suffix}`] || []).map((r) => ({
    key: `${r.brand_name}:${r.reference}`,
    label: (
      <>
        <span className="font-mono">{r.reference}</span>
        <span className="block text-xs text-muted-foreground">
          {[r.model_name, r.brand_name].filter(Boolean).join(' · ')}
        </span>
      </>
    ),
    value: r.user_count,
    text: `${sign}${r.user_count}`,
  }));

  return (
    <div className="space-y-6">
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Coches con ficha de catálogo</CardTitle>
          <CardDescription>
            A día de hoy. Popularidad y precios, en{' '}
            <Link to="/admin/slot-intelligence" className="underline underline-offset-4">
              Slot Database Intelligence
            </Link>
            .
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {data ? (
            <>
              <p>
                <span className="text-2xl font-bold tabular-nums">{formatPercent(percent(linked, total))}</span>
                <span className="ml-2 text-sm text-muted-foreground">
                  {formatNumber(linked)} de {formatNumber(total)}
                </span>
              </p>
              <Progress
                value={percent(linked, total)}
                aria-label="Coches con ficha"
                className="bg-muted"
                indicatorClassName="bg-[var(--chart-1)]"
              />
            </>
          ) : (
            !error && <Skeleton className="h-12 w-full" />
          )}
        </CardContent>
      </Card>

      <CatalogLinkQueue onLinked={load} />

      {data && (
        <section className="space-y-3" aria-labelledby="catalog-tops-heading">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="catalog-tops-heading" className="text-lg font-semibold tracking-tight">
              Lo más añadido
            </h2>
            <div className="flex items-center gap-2">
              <Switch id="catalog-tops-historic" checked={historic} onCheckedChange={(v) => setHistoric(!!v)} />
              <Label htmlFor="catalog-tops-historic" className="cursor-pointer font-normal">
                Total histórico
              </Label>
            </div>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="min-w-0">
              <CardHeader>
                <CardTitle className="text-base">Marcas</CardTitle>
                <CardDescription>Coches enlazados. Entre paréntesis, usuarios.</CardDescription>
              </CardHeader>
              <CardContent>
                <MetricsBarList rows={brands} empty={empty} />
              </CardContent>
            </Card>
            <Card className="min-w-0">
              <CardHeader>
                <CardTitle className="text-base">Referencias</CardTitle>
                <CardDescription>Usuarios que tienen ese coche.</CardDescription>
              </CardHeader>
              <CardContent>
                <MetricsBarList rows={refs} empty={empty} />
              </CardContent>
            </Card>
          </div>
        </section>
      )}
    </div>
  );
}
