import React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { BarChart3, Car, GitCompare, Wrench } from 'lucide-react';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Separator } from '../ui/separator';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '../ui/sheet';
import LapTimerTrainingLink from '../LapTimerTrainingLink';
import { formatLapTime, hasLapData, hasSessionDetail } from '../../utils/timingsListModel';
import { getRecordedFromLabel } from '../../utils/recordedFromLabel';
import { formatSessionDateTime, PositionBadge, SessionActionsMenu } from './timingsShared';

function Stat({ label, children }) {
  return (
    <div className="rounded-md bg-muted/60 p-2 text-center">
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className="font-mono font-semibold">{children}</div>
    </div>
  );
}

/** Hoja inferior (móvil) con el detalle de una combinación coche/carril/vueltas. */
export default function ComboDetailSheet({ combo, open, onOpenChange, actions }) {
  const { t } = useTranslation('timings');
  if (!combo) return null;
  const best = combo.best;
  const run = (fn) => () => {
    onOpenChange(false);
    fn();
  };
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="max-h-[85vh] overflow-y-auto rounded-t-xl p-4">
        <SheetHeader className="flex-row items-start justify-between gap-2 space-y-0 pr-8 text-left">
          <div className="min-w-0">
            <SheetDescription className="text-xs">
              {[combo.circuit_name, combo.lane ? t('lane', { lane: combo.lane }) : null].filter(Boolean).join(' · ')}
            </SheetDescription>
            <SheetTitle className="truncate text-lg">{combo.vehicle_label}</SheetTitle>
          </div>
          <PositionBadge position={combo.position} />
        </SheetHeader>

        <div className="mt-3 grid grid-cols-3 gap-2">
          <Stat label={t('list.col.bestLap')}>{formatLapTime(best.best_lap_time)}</Stat>
          <Stat label={combo.laps ? `${t('list.col.bestTotal')} (${t('list.lapsShort', { count: combo.laps })})` : t('list.col.bestTotal')}>
            {combo.bestTotal ? formatLapTime(combo.bestTotal.total_time) : '—'}
          </Stat>
          <Stat label={t('list.col.gap')}>{combo.gapToLeader == null ? '—' : `+${combo.gapToLeader.toFixed(3)}`}</Stat>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2">
          {hasLapData(best) && (
            <Button type="button" variant="outline" size="sm" onClick={run(() => actions.openAnalysis(best))}>
              <BarChart3 className="mr-1 size-4" />
              {t('list.actions.analysis')}
            </Button>
          )}
          {combo.sessions.length >= 2 && (
            <Button type="button" variant="outline" size="sm" onClick={run(() => actions.openCompare(combo.sessions))}>
              <GitCompare className="mr-1 size-4" />
              {t('list.actions.compare')}
            </Button>
          )}
          {hasSessionDetail(best) && (
            <Button type="button" variant="outline" size="sm" onClick={run(() => actions.openSetup(best))}>
              <Wrench className="mr-1 size-4" />
              {t('list.actions.setup')}
            </Button>
          )}
          <Button type="button" variant="outline" size="sm" asChild>
            <Link to={`/vehicles/${combo.vehicle_id}`}>
              <Car className="mr-1 size-4" />
              {t('list.actions.vehicle')}
            </Link>
          </Button>
          {combo.circuit_id && (
            <LapTimerTrainingLink vehicleId={combo.vehicle_id} circuitId={combo.circuit_id} lane={combo.lane} />
          )}
        </div>

        <p className="mb-1 mt-4 text-xs font-medium uppercase tracking-wide text-muted-foreground">{t('list.history')}</p>
        {combo.sessions.map((s, i) => (
          <React.Fragment key={s.id}>
            {i > 0 && <Separator />}
            <div className="flex items-center justify-between gap-2 py-2.5 text-sm">
              <div className="min-w-0">
                <div>{formatSessionDateTime(s.timing_date)}</div>
                <div className="truncate text-xs text-muted-foreground">
                  {[
                    getRecordedFromLabel(s.recorded_from),
                    s.total_time ? `${t('list.col.total')} ${formatLapTime(s.total_time)}` : null,
                    s.supply_voltage_volts != null ? `${Number(s.supply_voltage_volts).toFixed(2)} V` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {s.id === best.id && combo.sessions.length > 1 && <Badge className="text-[10px]">{t('list.best')}</Badge>}
                <span className="font-mono font-semibold">{formatLapTime(s.best_lap_time)}</span>
                <SessionActionsMenu
                  session={s}
                  actions={{
                    openSetup: (x) => run(() => actions.openSetup(x))(),
                    openAnalysis: (x) => run(() => actions.openAnalysis(x))(),
                    requestDelete: (v, id) => run(() => actions.requestDelete(v, id))(),
                  }}
                />
              </div>
            </div>
          </React.Fragment>
        ))}
      </SheetContent>
    </Sheet>
  );
}
