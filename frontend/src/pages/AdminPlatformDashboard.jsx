import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { LayoutDashboard, RefreshCw } from 'lucide-react';
import api from '../lib/axios';
import { cn } from '../lib/utils';
import { useAuth } from '../context/AuthContext';
import { isLicenseAdminUser } from '../lib/licenseAdmin';
import { PERIODS, periodRange, toDayInput } from '../utils/platformMetrics';
import { Alert, AlertDescription } from '../components/ui/alert';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { Skeleton } from '../components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs';
import MetricsCatalogTab from '../components/admin/metrics/MetricsCatalogTab';
import MetricsKpiCards from '../components/admin/metrics/MetricsKpiCards';
import MetricsPendingCard from '../components/admin/metrics/MetricsPendingCard';
import MetricsRetentionCard from '../components/admin/metrics/MetricsRetentionCard';
import MetricsShopClicksTab from '../components/admin/metrics/MetricsShopClicksTab';
import MetricsSourcesCard from '../components/admin/metrics/MetricsSourcesCard';
import MetricsSystemTab from '../components/admin/metrics/MetricsSystemTab';
import MetricsTrendCard from '../components/admin/metrics/MetricsTrendCard';
import MetricsUsersTab from '../components/admin/metrics/MetricsUsersTab';

const TABS = [
  { value: 'resumen', label: 'Resumen' },
  { value: 'usuarios', label: 'Usuarios' },
  { value: 'catalogo', label: 'Catálogo' },
  { value: 'ofertas', label: 'Ofertas' },
  { value: 'sistema', label: 'Sistema' },
];

const SESSION_SOURCES = {
  web: 'Web',
  lap_timer: 'Slot Lap Timer',
  slot_race_manager: 'DS-200 manager',
  smartrace: 'SmartRace',
  import: 'Importadas',
};

const VEHICLE_SOURCES = {
  manual: 'A mano',
  catalog: 'Desde el catálogo',
  barcode_scan: 'Escaneando el código de barras',
  import: 'Importados',
  api: 'Por la API',
  unknown: 'Sin dato (antes del 22 dic)',
};

/** Los enlaces antiguos con ?ref= o ?manufacturer= abren la cola de asignación. */
function tabFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const tab = params.get('tab');
  if (TABS.some((t) => t.value === tab)) return tab;
  return ['ref', 'q', 'manufacturer', 'mfg'].some((key) => params.get(key)) ? 'catalogo' : 'resumen';
}

function OverviewSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-label="Cargando métricas">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="h-32" />
        ))}
      </div>
      <Skeleton className="h-80 w-full" />
    </div>
  );
}

const AdminPlatformDashboard = () => {
  const { user } = useAuth();
  const isAdmin = isLicenseAdminUser(user);

  const [tab, setTab] = useState(tabFromUrl);
  const [period, setPeriod] = useState('30d');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const [refreshKey, setRefreshKey] = useState(0);
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const lastRequest = useRef(0);

  // refreshKey: «Actualizar» mueve el final del periodo a este momento.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const range = useMemo(() => periodRange(period, custom), [period, custom, refreshKey]);

  const load = useCallback(async () => {
    lastRequest.current += 1;
    const request = lastRequest.current;
    if (!range) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.get('/admin/platform-overview', {
        params: { from: range.from.toISOString(), to: range.to.toISOString() },
      });
      if (request === lastRequest.current) setOverview(data);
    } catch (err) {
      if (request !== lastRequest.current) return;
      setError(err.response?.data?.error || err.message || 'No se pudieron cargar las métricas');
      setOverview(null);
    } finally {
      if (request === lastRequest.current) setLoading(false);
    }
  }, [range]);

  useEffect(() => {
    if (isAdmin) void load();
  }, [isAdmin, load]);

  if (!isAdmin) return <Navigate to="/dashboard" replace />;

  // Sin el router: la cola de asignación también escribe su búsqueda en la URL.
  const openTab = (value) => {
    setTab(value);
    const params = new URLSearchParams(window.location.search);
    params.set('tab', value);
    window.history.replaceState(window.history.state, '', `${window.location.pathname}?${params}`);
  };

  const changePeriod = (value) => {
    if (value === 'custom' && range) setCustom({ from: toDayInput(range.from), to: toDayInput(range.to) });
    setPeriod(value);
  };

  const ready = overview?.ready ? overview : null;
  const pending = loading && !overview;
  const dim = cn('space-y-6', loading && 'opacity-60 transition-opacity');

  return (
    <div className="max-w-6xl space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <LayoutDashboard className="size-7" aria-hidden />
            Métricas de plataforma
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Las cifras del resumen se comparan con el periodo anterior de la misma duración.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          {period === 'custom' && (
            <>
              <div className="space-y-1">
                <Label htmlFor="metrics-from">Desde</Label>
                <Input
                  id="metrics-from"
                  type="date"
                  className="w-auto"
                  value={custom.from}
                  onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="metrics-to">Hasta</Label>
                <Input
                  id="metrics-to"
                  type="date"
                  className="w-auto"
                  value={custom.to}
                  onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))}
                />
              </div>
            </>
          )}
          <Select value={period} onValueChange={changePeriod}>
            <SelectTrigger className="w-48" aria-label="Periodo">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PERIODS.map((p) => (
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
            disabled={loading || !range}
            onClick={() => setRefreshKey((n) => n + 1)}
          >
            <RefreshCw className={cn('size-4', loading && 'animate-spin')} aria-hidden />
          </Button>
        </div>
      </div>

      {!range && (
        <Alert>
          <AlertDescription>Elige dos fechas válidas: la primera no puede ser posterior a la segunda.</AlertDescription>
        </Alert>
      )}
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {overview && !overview.ready && (
        <Alert>
          <AlertDescription>
            Falta la función que calcula el resumen. Ejecuta{' '}
            <span className="break-all font-mono">
              supabase/migrations/20261222180000_admin_platform_overview.sql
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
          {pending && <OverviewSkeleton />}
          {ready && (
            <div className={dim} aria-busy={loading}>
              <MetricsKpiCards kpis={ready.kpis} totals={ready.totals} />
              <MetricsTrendCard series={ready.series} bucket={ready.bucket} />
              <MetricsRetentionCard funnel={ready.funnel} trend={ready.retention_trend} goal={ready.goal} />
              <div className="grid gap-6 lg:grid-cols-3">
                <MetricsSourcesCard
                  title="Desde dónde llegan las sesiones"
                  description="Sesiones guardadas en el periodo, por app."
                  sources={ready.session_sources}
                  labels={SESSION_SOURCES}
                />
                <MetricsSourcesCard
                  title="Cómo se añaden los coches"
                  description="Coches añadidos en el periodo, por vía."
                  sources={ready.vehicle_sources}
                  labels={VEHICLE_SOURCES}
                />
                <MetricsPendingCard
                  pending={ready.pending}
                  saveErrors={ready.save_errors_total}
                  onOpenTab={openTab}
                />
              </div>
            </div>
          )}
        </TabsContent>

        <TabsContent value="usuarios" className="mt-6">
          {pending && <OverviewSkeleton />}
          {ready && (
            <div className={dim} aria-busy={loading}>
              <MetricsUsersTab cohorts={ready.cohorts} topUsers={ready.top_users} />
            </div>
          )}
        </TabsContent>

        <TabsContent value="catalogo" className="mt-6">
          <MetricsCatalogTab range={range} />
        </TabsContent>

        <TabsContent value="ofertas" className="mt-6">
          <MetricsShopClicksTab range={range} />
        </TabsContent>

        <TabsContent value="sistema" className="mt-6">
          <MetricsSystemTab overview={ready} />
        </TabsContent>
      </Tabs>
    </div>
  );
};

export default AdminPlatformDashboard;
