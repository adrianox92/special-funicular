import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Check, ChevronDown, ChevronsUpDown, Flag, RefreshCw, Square, Trash2, X } from 'lucide-react';
import api from '../lib/axios';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Alert, AlertDescription } from '../components/ui/alert';
import { Spinner } from '../components/ui/spinner';
import { Tabs, TabsList, TabsTrigger } from '../components/ui/tabs';
import { Popover, PopoverContent, PopoverTrigger } from '../components/ui/popover';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '../components/ui/command';
import { cn } from '../lib/utils';
import { toIntlLocale } from '../i18n/localeUtils';
import { formatDateTime, formatLapMs, sessionTypeKey, vehicleLabel } from '../components/integrations/smartraceUi';

function VehiclePicker({ vehicles, suggestions, value, onChange, disabled }) {
  const { t } = useTranslation('profile');
  const [open, setOpen] = useState(false);
  const selected = value ? vehicles.find((v) => v.id === value) : null;
  const suggestedIds = new Set(suggestions.map((v) => v.id));
  const rest = vehicles.filter((v) => !suggestedIds.has(v.id));

  const renderItem = (v) => (
    <CommandItem
      key={v.id}
      value={`${vehicleLabel(v)} ${v.reference || ''} ${v.id}`}
      onSelect={() => {
        setOpen(false);
        onChange(v.id);
      }}
    >
      <Check className={cn('size-4 shrink-0', value === v.id ? 'opacity-100' : 'opacity-0')} aria-hidden />
      <span className="truncate">{vehicleLabel(v)}</span>
      {v.reference && <span className="ml-auto shrink-0 text-xs text-muted-foreground">{v.reference}</span>}
    </CommandItem>
  );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          role="combobox"
          aria-expanded={open}
          aria-label={t('smartrace.sessions.chooseVehicle')}
          disabled={disabled}
          className="w-full min-w-0 justify-between overflow-hidden font-normal sm:w-72"
        >
          <span className={cn('min-w-0 truncate', !selected && 'text-muted-foreground')}>
            {selected ? vehicleLabel(selected) : t('smartrace.sessions.chooseVehicle')}
          </span>
          <ChevronsUpDown className="ml-2 size-4 shrink-0 opacity-50" aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[var(--radix-popover-trigger-width)] min-w-72 p-0" align="end">
        <Command>
          <CommandInput placeholder={t('smartrace.sessions.searchVehicle')} />
          <CommandList>
            <CommandEmpty>{t('smartrace.sessions.noVehicles')}</CommandEmpty>
            {suggestions.length > 0 && (
              <CommandGroup heading={t('smartrace.sessions.suggested')}>{suggestions.map(renderItem)}</CommandGroup>
            )}
            {rest.length > 0 && <CommandGroup heading={t('smartrace.sessions.garage')}>{rest.map(renderItem)}</CommandGroup>}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

function LapChips({ laps, bestMs }) {
  return (
    <ol className="mt-2 flex flex-wrap gap-1.5">
      {laps.map((l) => {
        const best = bestMs != null && Number(l.ms) === Number(bestMs);
        return (
          <li key={l.lap}>
            <Badge variant={best ? 'default' : 'outline'} className="font-mono font-normal tabular-nums">
              <span className="mr-1 opacity-60">{l.lap}</span>
              {formatLapMs(l.ms)}
            </Badge>
          </li>
        );
      })}
    </ol>
  );
}

function CarRow({ car, vehiclesById, vehicles, busy, onLink, onIgnore }) {
  const { t } = useTranslation('profile');
  const linkedVehicle = car.vehicle_id ? vehiclesById.get(car.vehicle_id) : null;
  const suggestions = (car.suggestions || []).map((id) => vehiclesById.get(id)).filter(Boolean);
  const open = car.status === 'pending' || car.status === 'error';
  const [selected, setSelected] = useState(suggestions[0]?.id || null);
  const [showLaps, setShowLaps] = useState(false);
  const laps = Array.isArray(car.lap_times) ? car.lap_times.filter((l) => l && Number(l.ms) > 0) : [];
  const name = car.external_name || t('smartrace.sessions.unnamedCar');

  return (
    <li className="grid grid-cols-1 gap-3 py-4 first:pt-0 last:pb-0 md:grid-cols-[minmax(0,1fr)_auto] md:items-start">
      <div className="min-w-0">
        <p className="font-medium leading-snug break-words" title={name}>
          {name}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          {car.driver_name && <span>{car.driver_name}</span>}
          <span>{t('smartrace.sessions.laps', { count: car.laps || 0 })}</span>
          <span>
            {t('smartrace.sessions.bestLabel')}{' '}
            <span className="font-mono tabular-nums text-foreground">{formatLapMs(car.best_lap_ms)}</span>
          </span>
          {laps.length > 0 && (
            <Button
              type="button"
              variant="link"
              size="sm"
              className="h-auto p-0 text-sm"
              aria-expanded={showLaps}
              onClick={() => setShowLaps((v) => !v)}
            >
              {showLaps ? t('smartrace.sessions.hideLaps') : t('smartrace.sessions.showLaps')}
              <ChevronDown className={cn('ml-1 size-3.5 transition-transform', showLaps && 'rotate-180')} aria-hidden />
            </Button>
          )}
        </div>
        {showLaps && <LapChips laps={laps} bestMs={car.best_lap_ms} />}
        {car.status === 'error' && car.error && <p className="mt-1 text-sm text-destructive">{car.error}</p>}
      </div>

      <div className="flex flex-wrap items-center gap-2 md:justify-end">
        {car.status === 'imported' && (
          <Badge variant="secondary" className="gap-1 font-normal">
            <Check className="size-3" aria-hidden />
            {linkedVehicle ? t('smartrace.sessions.savedIn', { vehicle: vehicleLabel(linkedVehicle) }) : t('smartrace.sessions.saved')}
          </Badge>
        )}
        {car.status === 'ignored' && <Badge variant="outline">{t('smartrace.sessions.ignored')}</Badge>}
        {open && (
          <>
            <div className="w-full min-w-0 sm:w-auto">
              <VehiclePicker vehicles={vehicles} suggestions={suggestions} value={selected} onChange={setSelected} disabled={busy} />
            </div>
            <Button size="sm" onClick={() => onLink(car, selected)} disabled={busy || !selected}>
              <Check className="size-4 mr-1" aria-hidden />
              {t('smartrace.sessions.save')}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => onIgnore(car)} disabled={busy}>
              <X className="size-4 mr-1" aria-hidden />
              {t('smartrace.sessions.notMine')}
            </Button>
          </>
        )}
      </div>
    </li>
  );
}

const STATUS_VARIANT = { pending: 'default', imported: 'secondary', open: 'outline', closing: 'outline' };

export default function SmartRaceSessions() {
  const { t, i18n } = useTranslation('profile');
  const locale = toIntlLocale(i18n.language);
  const [filter, setFilter] = useState('pending');
  const [data, setData] = useState({ sessions: [], vehicles: [] });
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState(null);
  const tRef = useRef(t);
  tRef.current = t;

  const load = useCallback(async () => {
    setError(null);
    try {
      const [sessionsRes, statusRes] = await Promise.all([
        api.get('/integrations/smartrace/sessions', { params: { status: filter } }),
        api.get('/integrations/smartrace'),
      ]);
      setData(sessionsRes.data);
      setStatus(statusRes.data);
    } catch (err) {
      setError(err.response?.data?.error || tRef.current('smartrace.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    setLoading(true);
    setData((prev) => ({ ...prev, sessions: [] }));
    load();
  }, [load]);

  const vehiclesById = useMemo(() => new Map((data.vehicles || []).map((v) => [v.id, v])), [data.vehicles]);

  const act = async (key, fn) => {
    setBusyId(key);
    setError(null);
    try {
      await fn();
      await load();
    } catch (err) {
      setError(err.response?.data?.error || t('smartrace.actionFailed'));
    } finally {
      setBusyId(null);
    }
  };

  const linkCar = (car, vehicleId) =>
    act(car.session_id, () => api.post(`/integrations/smartrace/cars/${car.id}/link`, { vehicle_id: vehicleId }));
  const ignoreCar = (car) => act(car.session_id, () => api.post(`/integrations/smartrace/cars/${car.id}/ignore`));
  const discard = (session) => act(session.id, () => api.post(`/integrations/smartrace/sessions/${session.id}/discard`));
  const closeOpen = () => act('open', () => api.post('/integrations/smartrace/sessions/close-open'));

  const sessions = data.sessions || [];
  const openSession = status?.open_session;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <Button asChild variant="ghost" size="sm" className="-ml-2 mb-1">
            <Link to="/profile">
              <ArrowLeft className="size-4 mr-1" aria-hidden />
              {t('smartrace.sessions.back')}
            </Link>
          </Button>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Flag className="size-6" aria-hidden />
            {t('smartrace.sessions.title')}
          </h1>
          <p className="text-muted-foreground">{t('smartrace.sessions.lead')}</p>
        </div>
        <Button variant="outline" onClick={() => { setLoading(true); load(); }} disabled={loading}>
          <RefreshCw className={cn('size-4 mr-2', loading && 'animate-spin')} aria-hidden />
          {t('smartrace.sessions.refresh')}
        </Button>
      </div>

      {status && !status.connected && (
        <Alert>
          <AlertDescription>
            {t('smartrace.sessions.notConnected')}{' '}
            <Link to="/profile" className="font-medium text-primary underline-offset-4 hover:underline">
              {t('smartrace.sessions.goProfile')}
            </Link>
          </AlertDescription>
        </Alert>
      )}

      {openSession && (
        <Card>
          <CardContent className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-medium">{t('smartrace.sessions.liveTitle')}</p>
              <p className="text-sm text-muted-foreground">
                {t('smartrace.openSession', {
                  track: openSession.track_name || t('smartrace.unknownTrack'),
                  laps: openSession.lap_count || 0,
                })}
              </p>
            </div>
            <Button variant="outline" onClick={closeOpen} disabled={busyId === 'open'}>
              {busyId === 'open' ? <Spinner className="size-4 mr-2" /> : <Square className="size-4 mr-2" aria-hidden />}
              {t('smartrace.sessions.closeNow')}
            </Button>
          </CardContent>
        </Card>
      )}

      <Tabs value={filter} onValueChange={setFilter}>
        <TabsList>
          <TabsTrigger value="pending">{t('smartrace.sessions.tabPending')}</TabsTrigger>
          <TabsTrigger value="all">{t('smartrace.sessions.tabAll')}</TabsTrigger>
        </TabsList>
      </Tabs>

      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {loading && sessions.length === 0 ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner className="size-4" />
          {t('smartrace.loading')}
        </div>
      ) : sessions.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            {filter === 'pending' ? t('smartrace.sessions.emptyPending') : t('smartrace.sessions.emptyAll')}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {sessions.map((s) => {
            const busy = busyId === s.id;
            const canDiscard = s.status === 'pending';
            return (
              <Card key={s.id}>
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <CardTitle className="text-lg">{s.track_name || t('smartrace.unknownTrack')}</CardTitle>
                        <Badge variant="outline" className="font-normal">{t(`smartrace.types.${sessionTypeKey(s.type)}`)}</Badge>
                        {(filter === 'all' || s.status !== 'pending') && (
                          <Badge variant={STATUS_VARIANT[s.status] || 'outline'}>{t(`smartrace.status.${s.status}`)}</Badge>
                        )}
                      </div>
                      <CardDescription className="mt-1">
                        {[
                          formatDateTime(s.started_at, locale),
                          t('smartrace.sessions.carsCount', { count: s.cars.length }),
                          t('smartrace.sessions.laps', { count: s.lap_count || s.cars.reduce((n, c) => n + (c.laps || 0), 0) }),
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </CardDescription>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {busy && <Spinner className="size-4" />}
                      {canDiscard && (
                        <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => discard(s)} disabled={busy} aria-label={t('smartrace.sessions.discard')}>
                          <Trash2 className="size-4" aria-hidden />
                          <span className="ml-1 hidden sm:inline">{t('smartrace.sessions.discard')}</span>
                        </Button>
                      )}
                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  <ul className="divide-y">
                    {s.cars.map((car) => (
                      <CarRow
                        key={car.id}
                        car={car}
                        vehicles={data.vehicles || []}
                        vehiclesById={vehiclesById}
                        busy={busy}
                        onLink={linkCar}
                        onIgnore={ignoreCar}
                      />
                    ))}
                  </ul>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
