import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Check, ChevronsUpDown, Flag, RefreshCw, Search, Square, Trash2, X } from 'lucide-react';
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

function VehiclePicker({ vehicles, onPick, disabled }) {
  const { t } = useTranslation('profile');
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size="sm" role="combobox" aria-expanded={open} disabled={disabled} className="justify-between font-normal">
          <span className="flex items-center gap-2">
            <Search className="size-4 opacity-60" aria-hidden />
            {t('smartrace.sessions.otherVehicle')}
          </span>
          <ChevronsUpDown className="ml-2 size-4 opacity-50" aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72 p-0" align="start">
        <Command>
          <CommandInput placeholder={t('smartrace.sessions.searchVehicle')} />
          <CommandList>
            <CommandEmpty>{t('smartrace.sessions.noVehicles')}</CommandEmpty>
            <CommandGroup>
              {vehicles.map((v) => (
                <CommandItem
                  key={v.id}
                  value={`${vehicleLabel(v)} ${v.reference || ''} ${v.id}`}
                  onSelect={() => {
                    setOpen(false);
                    onPick(v.id);
                  }}
                >
                  {vehicleLabel(v)}
                  {v.reference && <span className="ml-auto text-xs text-muted-foreground">{v.reference}</span>}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

function CarRow({ car, vehiclesById, vehicles, busy, onLink, onIgnore }) {
  const { t } = useTranslation('profile');
  const linkedVehicle = car.vehicle_id ? vehiclesById.get(car.vehicle_id) : null;
  const suggestions = (car.suggestions || []).map((id) => vehiclesById.get(id)).filter(Boolean);
  const open = car.status === 'pending' || car.status === 'error';

  return (
    <li className="flex flex-col gap-3 py-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <p className="font-medium truncate">{car.external_name || t('smartrace.sessions.unnamedCar')}</p>
        <p className="text-sm text-muted-foreground">
          {[car.driver_name, t('smartrace.sessions.laps', { count: car.laps }), t('smartrace.sessions.best', { time: formatLapMs(car.best_lap_ms) })]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {car.status === 'error' && car.error && <p className="text-sm text-destructive mt-1">{car.error}</p>}
      </div>

      <div className="flex flex-wrap items-center gap-2 sm:justify-end">
        {car.status === 'imported' && (
          <Badge variant="secondary" className="gap-1">
            <Check className="size-3" aria-hidden />
            {linkedVehicle ? t('smartrace.sessions.savedIn', { vehicle: vehicleLabel(linkedVehicle) }) : t('smartrace.sessions.saved')}
          </Badge>
        )}
        {car.status === 'ignored' && <Badge variant="outline">{t('smartrace.sessions.ignored')}</Badge>}
        {open && (
          <>
            {suggestions.map((v) => (
              <Button key={v.id} size="sm" onClick={() => onLink(car, v.id)} disabled={busy}>
                {vehicleLabel(v)}
              </Button>
            ))}
            <VehiclePicker vehicles={vehicles} onPick={(id) => onLink(car, id)} disabled={busy} />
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
                <CardHeader className="pb-2">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <CardTitle className="text-lg">{s.track_name || t('smartrace.unknownTrack')}</CardTitle>
                      <CardDescription>
                        {[t(`smartrace.types.${sessionTypeKey(s.type)}`), formatDateTime(s.started_at, locale)].filter(Boolean).join(' · ')}
                      </CardDescription>
                    </div>
                    <div className="flex items-center gap-2">
                      {busy && <Spinner className="size-4" />}
                      <Badge variant={STATUS_VARIANT[s.status] || 'outline'}>{t(`smartrace.status.${s.status}`)}</Badge>
                      {canDiscard && (
                        <Button size="sm" variant="ghost" onClick={() => discard(s)} disabled={busy} aria-label={t('smartrace.sessions.discard')}>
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
                  {s.status === 'pending' && (
                    <p className="mt-2 text-xs text-muted-foreground">{t('smartrace.sessions.linkHint')}</p>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
