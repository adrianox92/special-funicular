import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Plus, Upload } from 'lucide-react';
import { toast } from 'sonner';
import api from '../lib/axios';
import TimingSpecsModal from './TimingSpecsModal';
import ImportTimingsModal from './ImportTimingsModal';
import SessionComparisonModal from './SessionComparisonModal';
import SessionPerformanceModal from './SessionPerformanceModal';
import TimingsEmptyState from './TimingsEmptyState';
import TimingsKpiCards from './timings/TimingsKpiCards';
import TimingsFilters from './timings/TimingsFilters';
import CircuitRankingCard from './timings/CircuitRankingCard';
import ComboDetailSheet from './timings/ComboDetailSheet';
import RecentSessionsView from './timings/RecentSessionsView';
import { Button } from './ui/button';
import { Alert, AlertDescription } from './ui/alert';
import { Card, CardContent } from './ui/card';
import { Spinner } from './ui/spinner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from './ui/alert-dialog';
import { parseTimingsListFilterFromSearch } from '../utils/timingsListQuery';
import {
  buildCircuitSections,
  computeTimingsKpis,
  filterByPeriod,
  findPersonalBestIds,
} from '../utils/timingsListModel';

/** Igual que VehicleList: GET /vehicles está paginado (25 por defecto). */
const TIMINGS_VEHICLES_PAGE_LIMIT = 10000;

const EMPTY_FILTER = { vehicle: '', circuit_id: '', period: 'all' };

const TimingsList = () => {
  const { t } = useTranslation('timings');
  const { t: tCommon } = useTranslation('common');
  const [searchParams] = useSearchParams();
  const [timings, setTimings] = useState([]);
  const [vehicles, setVehicles] = useState({});
  const [circuits, setCircuits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [view, setView] = useState('circuit');
  const [filter, setFilter] = useState(() => ({
    ...EMPTY_FILTER,
    ...parseTimingsListFilterFromSearch(searchParams),
  }));

  const [specsTiming, setSpecsTiming] = useState(null);
  const [performanceTiming, setPerformanceTiming] = useState(null);
  const [comparisonSessions, setComparisonSessions] = useState(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [sheetCombo, setSheetCombo] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [vehiclesResponse, timingsResponse, circuitsResponse] = await Promise.allSettled([
        api.get('/vehicles', { params: { page: 1, limit: TIMINGS_VEHICLES_PAGE_LIMIT } }),
        api.get('/timings'),
        api.get('/circuits'),
      ]);
      if (vehiclesResponse.status === 'rejected') throw vehiclesResponse.reason;
      if (timingsResponse.status === 'rejected') throw timingsResponse.reason;

      const vehiclesMap = {};
      (vehiclesResponse.value.data?.vehicles || []).forEach((vehicle) => {
        vehiclesMap[vehicle.id] = vehicle;
      });
      setVehicles(vehiclesMap);
      setTimings(Array.isArray(timingsResponse.value.data) ? timingsResponse.value.data : []);
      setCircuits(circuitsResponse.status === 'fulfilled' ? circuitsResponse.value.data || [] : []);
    } catch (err) {
      console.error('Error al cargar datos:', err);
      setError(err.response?.data?.error || t('loadError'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const reloadTimings = async () => {
    try {
      const { data } = await api.get('/timings');
      setTimings(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error(err);
      toast.error(err.response?.data?.error || t('refreshError'));
    }
  };

  const confirmDeleteSession = async () => {
    const target = deleteTarget;
    setDeleteTarget(null);
    if (!target) return;
    try {
      const response = await api.delete(`/vehicles/${target.vehicleId}/timings/${target.timingId}`);
      if (response.data?.position_updated) {
        toast.success(t('deleteSuccess', { circuit: response.data.circuit }));
      }
      await reloadTimings();
    } catch (err) {
      console.error(err);
      toast.error(err.response?.data?.error || t('deleteError'));
    }
  };

  const actions = useMemo(
    () => ({
      openSetup: (session) => setSpecsTiming(session),
      openAnalysis: (session) => setPerformanceTiming(session),
      openCompare: (sessions) => setComparisonSessions(sessions),
      requestDelete: (vehicleId, timingId) => {
        if (vehicleId == null || timingId == null) return;
        setDeleteTarget({ vehicleId, timingId });
      },
    }),
    [],
  );

  const vehicleOptions = useMemo(
    () =>
      Object.values(vehicles).sort((a, b) =>
        `${a.manufacturer ?? ''} ${a.model ?? ''}`
          .trim()
          .localeCompare(`${b.manufacturer ?? ''} ${b.model ?? ''}`.trim(), undefined, { sensitivity: 'base' }),
      ),
    [vehicles],
  );

  const kpis = useMemo(() => computeTimingsKpis(timings), [timings]);
  const personalBestIds = useMemo(() => findPersonalBestIds(timings), [timings]);
  const periodTimings = useMemo(() => filterByPeriod(timings, filter.period), [timings, filter.period]);

  const selectedCircuit = useMemo(
    () => circuits.find((c) => String(c.id) === String(filter.circuit_id)),
    [circuits, filter.circuit_id],
  );

  /** Filtro por circuito: por id o, en registros antiguos sin circuit_id, por nombre. */
  const matchesCircuit = useCallback(
    (circuitId, circuitName) =>
      !filter.circuit_id ||
      String(circuitId) === String(filter.circuit_id) ||
      (selectedCircuit && circuitName === selectedCircuit.name),
    [filter.circuit_id, selectedCircuit],
  );
  const matchesVehicle = useCallback(
    (vehicleId) => !filter.vehicle || String(vehicleId) === String(filter.vehicle),
    [filter.vehicle],
  );

  // La posición se calcula con todas las combinaciones del circuito; los filtros solo ocultan filas.
  const sections = useMemo(
    () =>
      buildCircuitSections(periodTimings, { noCircuit: t('noCircuit') })
        .filter((s) => matchesCircuit(s.circuit_id, s.name))
        .map((s) => ({ ...s, combos: s.combos.filter((c) => matchesVehicle(c.vehicle_id)) }))
        .filter((s) => s.combos.length > 0),
    [periodTimings, t, matchesCircuit, matchesVehicle],
  );

  const recentSessions = useMemo(
    () =>
      periodTimings.filter(
        (s) => matchesVehicle(s.vehicle_id) && matchesCircuit(s.circuit_id || s.circuits?.id, s.circuit || s.circuits?.name),
      ),
    [periodTimings, matchesVehicle, matchesCircuit],
  );

  if (loading) {
    return (
      <div className="flex min-h-[200px] items-center justify-center">
        <Spinner className="size-8" />
      </div>
    );
  }

  if (error) {
    return (
      <Alert variant="destructive">
        <AlertDescription>
          <p className="font-semibold">{tCommon('actions.error')}</p>
          <p>{error}</p>
          <Button variant="outline" size="sm" onClick={loadData} className="mt-2">
            {tCommon('actions.retry')}
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  const emptyFiltered = (
    <Card>
      <CardContent className="py-8 text-center text-sm text-muted-foreground">{t('emptyFiltered')}</CardContent>
    </Card>
  );

  return (
    <div className="space-y-5 py-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">{t('title')}</h1>
          <p className="text-sm text-muted-foreground">{t('list.subtitle')}</p>
        </div>
        <div className="flex w-full gap-2 sm:w-auto">
          <Button type="button" variant="outline" className="flex-1 sm:flex-none" onClick={() => setShowImportModal(true)}>
            <Upload className="mr-1.5 size-4" />
            {t('import')}
          </Button>
          <Button asChild className="flex-1 sm:flex-none">
            <Link to="/session">
              <Plus className="mr-1.5 size-4" />
              {t('newSession')}
            </Link>
          </Button>
        </div>
      </div>

      {timings.length === 0 ? (
        <TimingsEmptyState hasVehicles={Object.keys(vehicles).length > 0} />
      ) : (
        <>
          <TimingsKpiCards kpis={kpis} />

          <Tabs value={view} onValueChange={setView} className="space-y-4">
            <TabsList className="w-full sm:w-auto">
              <TabsTrigger value="circuit" className="flex-1 sm:flex-none">
                {t('list.tabs.circuit')}
              </TabsTrigger>
              <TabsTrigger value="recent" className="flex-1 sm:flex-none">
                {t('list.tabs.recent')}
              </TabsTrigger>
            </TabsList>

            <TimingsFilters
              vehicles={vehicleOptions}
              circuits={circuits}
              filter={filter}
              onChange={setFilter}
              onClear={() => setFilter(EMPTY_FILTER)}
            />

            <TabsContent value="circuit" className="mt-0 space-y-4">
              {sections.length === 0
                ? emptyFiltered
                : sections.map((section) => (
                    <CircuitRankingCard
                      key={section.key}
                      section={section}
                      actions={actions}
                      onOpenCombo={setSheetCombo}
                    />
                  ))}
            </TabsContent>

            <TabsContent value="recent" className="mt-0">
              <RecentSessionsView sessions={recentSessions} personalBestIds={personalBestIds} actions={actions} />
            </TabsContent>
          </Tabs>
        </>
      )}

      <ComboDetailSheet
        combo={sheetCombo}
        open={Boolean(sheetCombo)}
        onOpenChange={(open) => !open && setSheetCombo(null)}
        actions={actions}
      />
      <TimingSpecsModal
        show={Boolean(specsTiming)}
        onHide={() => setSpecsTiming(null)}
        setupSnapshot={specsTiming?.setup_snapshot}
        timing={specsTiming}
      />
      <SessionComparisonModal
        show={Boolean(comparisonSessions)}
        onHide={() => setComparisonSessions(null)}
        sessions={comparisonSessions || []}
      />
      <SessionPerformanceModal
        show={Boolean(performanceTiming)}
        onHide={() => setPerformanceTiming(null)}
        timing={performanceTiming}
      />
      <ImportTimingsModal
        open={showImportModal}
        onOpenChange={setShowImportModal}
        vehicles={Object.values(vehicles)}
        circuits={circuits}
        defaultVehicleId={filter.vehicle || undefined}
        defaultCircuitId={filter.circuit_id || undefined}
        onImported={loadData}
      />

      <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('deleteConfirmTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('deleteConfirmBody')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel type="button">{tCommon('actions.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              type="button"
              onClick={confirmDeleteSession}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {t('delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default TimingsList;
