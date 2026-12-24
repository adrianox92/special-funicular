import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { LineChart, RefreshCw } from 'lucide-react';
import api from '../lib/axios';
import { cn } from '../lib/utils';
import { useAuth } from '../context/AuthContext';
import { isLicenseAdminUser } from '../lib/licenseAdmin';
import { PERIODS, periodRange } from '../utils/platformMetrics';
import { CAR_SORTS, CAR_VIEWS, optionOrFirst } from '../utils/slotIntelligence';
import { Alert, AlertDescription } from '../components/ui/alert';
import { Button } from '../components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { Skeleton } from '../components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs';
import CarDetailSheet from '../components/admin/intelligence/CarDetailSheet';
import IntelligenceBrandsTab from '../components/admin/intelligence/IntelligenceBrandsTab';
import IntelligenceCarsTab from '../components/admin/intelligence/IntelligenceCarsTab';
import IntelligenceOverviewTab from '../components/admin/intelligence/IntelligenceOverviewTab';
import IntelligenceShopsTab from '../components/admin/intelligence/IntelligenceShopsTab';

const TABS = [
  { value: 'resumen', label: 'Resumen' },
  { value: 'coches', label: 'Coches' },
  { value: 'marcas', label: 'Marcas' },
  { value: 'tiendas', label: 'Tiendas' },
];
const PERIOD_OPTIONS = PERIODS.filter((p) => p.value !== 'custom');

const AdminSlotIntelligence = () => {
  const { user } = useAuth();
  const isAdmin = isLicenseAdminUser(user);

  const [params, setParams] = useSearchParams();
  const tab = optionOrFirst(TABS, params.get('tab'));
  const filters = {
    view: optionOrFirst(CAR_VIEWS, params.get('view')),
    sort: optionOrFirst(CAR_SORTS, params.get('sort')),
    brand: params.get('brand') || '',
  };

  const [period, setPeriod] = useState('30d');
  const [refreshKey, setRefreshKey] = useState(0);
  const [carId, setCarId] = useState(null);
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const lastRequest = useRef(0);

  // refreshKey: «Actualizar» mueve el final del periodo a este momento.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const range = useMemo(() => periodRange(period), [period, refreshKey]);

  const load = useCallback(async () => {
    lastRequest.current += 1;
    const request = lastRequest.current;
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.get('/admin/slot-intelligence/overview', {
        params: { from: range.from.toISOString(), to: range.to.toISOString() },
      });
      if (request === lastRequest.current) setOverview(data);
    } catch (err) {
      if (request !== lastRequest.current) return;
      setError(err.response?.data?.error || 'No se ha podido cargar la inteligencia.');
      setOverview(null);
    } finally {
      if (request === lastRequest.current) setLoading(false);
    }
  }, [range]);

  useEffect(() => {
    if (isAdmin) void load();
  }, [isAdmin, load]);

  if (!isAdmin) return <Navigate to="/dashboard" replace />;

  /** Cambiar de pestaña deja una entrada en el historial; ajustar un filtro, no. */
  const openTab = (value) => setParams({ tab: value });
  const openCars = (next) => setParams({ tab: 'coches', ...next });
  const changeFilters = (next) => {
    const merged = Object.entries({ ...filters, ...next }).filter(([, value]) => value);
    setParams({ tab: 'coches', ...Object.fromEntries(merged) }, { replace: true });
  };

  const ready = overview?.ready ? overview : null;
  const content = (render) => (
    <>
      {loading && !overview && <Skeleton className="h-96 w-full" role="status" aria-label="Cargando inteligencia" />}
      {ready && (
        <div className={cn(loading && 'opacity-60 transition-opacity')} aria-busy={loading}>
          {render(ready)}
        </div>
      )}
    </>
  );

  return (
    <div className="max-w-6xl space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <LineChart className="size-7 shrink-0" aria-hidden />
            Slot Database Intelligence
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Qué coches se coleccionan, cuáles se buscan, cuánto se paga y dónde se compran.
          </p>
        </div>
        <div className="flex items-end gap-2">
          <Select value={period} onValueChange={setPeriod}>
            <SelectTrigger className="w-48" aria-label="Periodo">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PERIOD_OPTIONS.map((p) => (
                <SelectItem key={p.value} value={p.value}>
                  {p.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Actualizar"
            disabled={loading}
            onClick={() => setRefreshKey((n) => n + 1)}
          >
            <RefreshCw className={cn('size-4', loading && 'animate-spin')} aria-hidden />
          </Button>
        </div>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {overview && !overview.ready && (
        <Alert>
          <AlertDescription>
            Faltan las funciones que calculan esta página. Ejecuta{' '}
            <span className="break-all font-mono">
              supabase/migrations/20261224160000_slot_intelligence_market.sql
            </span>{' '}
            en Supabase.
          </AlertDescription>
        </Alert>
      )}

      <Tabs value={tab} onValueChange={openTab}>
        <TabsList className="h-auto flex-wrap justify-start">
          {TABS.map((t) => (
            <TabsTrigger key={t.value} value={t.value}>
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="resumen" className="mt-6">
          {content((data) => (
            <IntelligenceOverviewTab overview={data} onOpenCar={setCarId} onSeeCars={openCars} />
          ))}
        </TabsContent>
        <TabsContent value="coches" className="mt-6">
          <IntelligenceCarsTab
            range={range}
            filters={filters}
            onFiltersChange={changeFilters}
            onOpenCar={setCarId}
          />
        </TabsContent>
        <TabsContent value="marcas" className="mt-6">
          {content((data) => (
            <IntelligenceBrandsTab brands={data.brands} onOpenBrand={(brand) => openCars({ brand })} />
          ))}
        </TabsContent>
        <TabsContent value="tiendas" className="mt-6">
          {content((data) => (
            <IntelligenceShopsTab shops={data.shops} places={data.places} />
          ))}
        </TabsContent>
      </Tabs>

      <CarDetailSheet carId={carId} range={range} onClose={() => setCarId(null)} />
    </div>
  );
};

export default AdminSlotIntelligence;
