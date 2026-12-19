import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowDownRight, ArrowUpRight, Minus, Plus, Trophy, Wrench, X } from 'lucide-react';
import { Card, CardContent, CardHeader } from './ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';
import { cn } from './ui/utils';
import { getVehicleComponentTypeLabel } from '../data/componentTypes';
import { getIntlLocale } from '../utils/formatUtils';
import {
  computeLaneChangeImpact,
  groupLaneImpactByCircuit,
  formatSetupInsightTime as formatTime,
} from '../utils/setupIntelligence';

const ALL = '__all__';
const MAX_LABEL = 60;

const truncate = (s, n = MAX_LABEL) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** Nombre completo de una pieza (para tooltips y el detalle). */
const fullName = (c) => {
  if (!c) return '—';
  const name = c.element || c.manufacturer || '—';
  const extra = [];
  if (c.teeth != null) extra.push(`${c.teeth}T`);
  if (c.rpm != null) extra.push(`${c.rpm} RPM`);
  return extra.length ? `${name} (${extra.join(', ')})` : name;
};

/** Nombre corto: si solo cambian dientes o RPM, muestra solo eso. */
const shortPair = (from, to) => {
  if (from && to && (from.element || '') === (to.element || '')) {
    if (from.teeth != null || to.teeth != null) return [`${from.teeth ?? '—'}T`, `${to.teeth ?? '—'}T`];
    if (from.rpm != null || to.rpm != null) return [`${from.rpm ?? '—'} RPM`, `${to.rpm ?? '—'} RPM`];
  }
  return [truncate(fullName(from), 28), truncate(fullName(to), 28)];
};

export const describeItemShort = (item, t) => {
  const type = getVehicleComponentTypeLabel(item.component_type);
  if (item.kind === 'added') return t('analysis.laneImpact.itemAdded', { type, name: truncate(fullName(item.to)) });
  if (item.kind === 'removed') return t('analysis.laneImpact.itemRemoved', { type, name: truncate(fullName(item.from)) });
  const [a, b] = shortPair(item.from, item.to);
  return `${type}: ${a} → ${b}`;
};

const describeItemFull = (item) => {
  const type = getVehicleComponentTypeLabel(item.component_type);
  if (item.kind === 'added') return `${type}: + ${fullName(item.to)}`;
  if (item.kind === 'removed') return `${type}: − ${fullName(item.from)}`;
  return `${type}: ${fullName(item.from)} → ${fullName(item.to)}`;
};

const formatDelta = (sec) => `${sec > 0 ? '+' : sec < 0 ? '−' : '±'}${Math.abs(sec).toFixed(3)} s`;

const DIRECTION_STYLES = {
  improved: 'bg-green-100 text-green-800 dark:bg-green-950/60 dark:text-green-300',
  worsened: 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300',
  neutral: 'bg-muted text-muted-foreground',
};

const DirectionIcon = ({ direction }) => {
  if (direction === 'improved') return <ArrowDownRight className="size-3.5" aria-hidden />;
  if (direction === 'worsened') return <ArrowUpRight className="size-3.5" aria-hidden />;
  return <Minus className="size-3.5" aria-hidden />;
};

const KindIcon = ({ kind }) => {
  if (kind === 'added') return <Plus className="size-3.5 shrink-0 text-green-600 dark:text-green-400" aria-hidden />;
  if (kind === 'removed') return <X className="size-3.5 shrink-0 text-red-600 dark:text-red-400" aria-hidden />;
  return <Wrench className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />;
};

const DeltaBadge = ({ result, t }) => (
  <span
    className={cn(
      'inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 font-mono text-xs font-semibold',
      DIRECTION_STYLES[result.direction],
    )}
    title={t(`analysis.laneImpact.direction.${result.direction}`)}
  >
    <DirectionIcon direction={result.direction} />
    {formatDelta(result.deltaSec)}
  </span>
);

const ChangeChips = ({ summary, t }) => {
  const items = summary?.items ?? [];
  if (items.length === 0) {
    return <span className="text-sm text-muted-foreground">{t('analysis.laneImpact.onlyReclassified')}</span>;
  }
  return (
    <ul className="flex flex-wrap gap-1.5">
      {items.map((item, i) => (
        <li
          key={`${item.component_type}-${i}`}
          className="inline-flex max-w-full items-start gap-1.5 rounded-lg border bg-background px-2.5 py-1 text-sm"
          title={describeItemFull(item)}
        >
          <span className="mt-0.5"><KindIcon kind={item.kind} /></span>
          <span className="break-words">{describeItemShort(item, t)}</span>
        </li>
      ))}
    </ul>
  );
};

/**
 * Qué cambio de reglaje mejoró (o empeoró) la mejor vuelta en cada circuito y carril.
 * Usa el setup_snapshot guardado con cada sesión de tiempos.
 */
const LaneChangeImpact = ({ timings = [] }) => {
  const { t } = useTranslation('vehicles');
  const [circuitFilter, setCircuitFilter] = useState(ALL);

  const circuits = useMemo(
    () => groupLaneImpactByCircuit(computeLaneChangeImpact(timings)),
    [timings],
  );

  const visible = circuitFilter === ALL ? circuits : circuits.filter((c) => c.key === circuitFilter);

  const locale = getIntlLocale();
  const formatDate = (d) => (d ? new Date(d).toLocaleDateString(locale) : '—');

  return (
    <Card className="border-primary/20">
      <CardHeader className="pb-2">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h5 className="font-semibold">{t('analysis.laneImpact.title')}</h5>
            <p className="text-sm text-muted-foreground mt-1">{t('analysis.laneImpact.hint')}</p>
          </div>
          {circuits.length > 1 && (
            <Select value={circuitFilter} onValueChange={setCircuitFilter}>
              <SelectTrigger className="w-full sm:w-56" aria-label={t('analysis.laneImpact.circuitFilter')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('analysis.laneImpact.allCircuits')}</SelectItem>
                {circuits.map((c) => (
                  <SelectItem key={c.key} value={c.key}>{c.circuitLabel}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-6">
        {circuits.length === 0 && (
          <p className="text-sm text-muted-foreground">{t('analysis.laneImpact.empty')}</p>
        )}

        {visible.map((circuit) => (
          <section key={circuit.key} className="space-y-3" aria-label={circuit.circuitLabel}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h6 className="text-base font-semibold">{circuit.circuitLabel}</h6>
              <span className="text-xs text-muted-foreground">
                {circuit.lanes
                  .map((l) => t('analysis.laneImpact.laneBest', { lane: l.lane, best: formatTime(l.bestSec) }))
                  .join(' · ')}
              </span>
            </div>

            {circuit.best ? (
              <div className="flex items-start gap-2 rounded-md border border-green-500/30 bg-green-500/5 px-3 py-2 text-sm">
                <Trophy className="mt-0.5 size-4 shrink-0 text-green-600 dark:text-green-400" aria-hidden />
                <span>
                  {t('analysis.laneImpact.bestChangeShort', {
                    delta: Math.abs(circuit.best.result.deltaSec).toFixed(3),
                    lane: circuit.best.result.lane,
                    date: formatDate(circuit.best.event.date),
                  })}
                </span>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">{t('analysis.laneImpact.noImprovement')}</p>
            )}

            <ol className="space-y-3">
              {circuit.events.map((event) => {
                const isBest = circuit.best?.event === event;
                return (
                  <li
                    key={event.key}
                    className={cn(
                      'rounded-lg border p-3 space-y-3',
                      isBest && 'border-green-500/40 bg-green-500/5',
                    )}
                  >
                    <div className="space-y-1.5">
                      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                        {t('analysis.laneImpact.changeOn', { date: formatDate(event.date) })}
                      </p>
                      <ChangeChips summary={event.summary} t={t} />
                      {event.summary?.moved?.length > 0 && (
                        <p className="text-xs text-muted-foreground">
                          {t('analysis.laneImpact.reclassified', { count: event.summary.moved.length })}
                        </p>
                      )}
                    </div>

                    <div className="divide-y rounded-md border bg-background">
                      {event.results.map((r) => (
                        <div
                          key={r.lane}
                          className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2 text-sm"
                        >
                          <span className="whitespace-nowrap font-medium">{t('analysis.laneImpact.laneLabel', { lane: r.lane })}</span>
                          <span className="ml-auto flex items-center gap-2 sm:gap-3">
                            <span className="whitespace-nowrap font-mono text-xs text-muted-foreground sm:text-sm">
                              {formatTime(r.beforeSec)} → <span className="text-foreground">{formatTime(r.afterSec)}</span>
                            </span>
                            <DeltaBadge result={r} t={t} />
                          </span>
                        </div>
                      ))}
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        ))}

        <p className="text-xs text-muted-foreground">{t('analysis.laneImpact.disclaimer')}</p>
      </CardContent>
    </Card>
  );
};

export default LaneChangeImpact;
