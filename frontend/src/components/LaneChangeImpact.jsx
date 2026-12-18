import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowDownRight, ArrowUpRight, Minus, Trophy } from 'lucide-react';
import { Card, CardContent, CardHeader } from './ui/card';
import { Badge } from './ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from './ui/table';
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
  formatSetupInsightTime as formatTime,
} from '../utils/setupIntelligence';

const ALL = '__all__';

const describeComponent = (c) => {
  const name = [c.manufacturer, c.element].filter(Boolean).join(' ') || '—';
  const extra = [];
  if (c.teeth != null) extra.push(`${c.teeth}T`);
  if (c.rpm != null) extra.push(`${c.rpm} RPM`);
  if (c.size) extra.push(c.size);
  if (c.material) extra.push(c.material);
  return extra.length ? `${name} (${extra.join(', ')})` : name;
};

const describeSide = (items) => (items.length ? items.map(describeComponent).join(' + ') : '—');

export const describeDiff = (d) =>
  `${getVehicleComponentTypeLabel(d.component_type)}: ${describeSide(d.before)} → ${describeSide(d.after)}`;

const formatDelta = (sec) => `${sec > 0 ? '+' : sec < 0 ? '−' : '±'}${Math.abs(sec).toFixed(3)} s`;

const DIRECTION_STYLES = {
  improved: 'border-transparent bg-green-100 text-green-800 dark:bg-green-950/60 dark:text-green-300',
  worsened: 'border-transparent bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300',
  neutral: 'border-transparent bg-muted text-muted-foreground',
};

const DirectionIcon = ({ direction }) => {
  if (direction === 'improved') return <ArrowDownRight className="size-3.5" aria-hidden />;
  if (direction === 'worsened') return <ArrowUpRight className="size-3.5" aria-hidden />;
  return <Minus className="size-3.5" aria-hidden />;
};

/**
 * Qué cambio de reglaje mejoró (o empeoró) la mejor vuelta en cada circuito y carril.
 * Usa el setup_snapshot guardado con cada sesión de tiempos.
 */
const LaneChangeImpact = ({ timings = [] }) => {
  const { t } = useTranslation('vehicles');
  const [circuitFilter, setCircuitFilter] = useState(ALL);

  const lanes = useMemo(() => computeLaneChangeImpact(timings), [timings]);
  const lanesWithChanges = useMemo(() => lanes.filter((l) => l.changes.length > 0), [lanes]);
  const lanesWithoutChanges = lanes.length - lanesWithChanges.length;

  const circuits = useMemo(() => {
    const seen = new Map();
    lanesWithChanges.forEach((l) => {
      const id = l.circuitId || l.circuitLabel;
      if (!seen.has(id)) seen.set(id, l.circuitLabel);
    });
    return [...seen.entries()].map(([id, label]) => ({ id, label }));
  }, [lanesWithChanges]);

  const visible = circuitFilter === ALL
    ? lanesWithChanges
    : lanesWithChanges.filter((l) => (l.circuitId || l.circuitLabel) === circuitFilter);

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
                  <SelectItem key={c.id} value={c.id}>{c.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        {lanesWithChanges.length === 0 && (
          <p className="text-sm text-muted-foreground">{t('analysis.laneImpact.empty')}</p>
        )}

        {visible.map((lane) => (
          <section key={lane.key} className="space-y-2" aria-label={`${lane.circuitLabel} · ${lane.lane}`}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h6 className="font-medium">
                {t('analysis.laneImpact.laneHeading', { circuit: lane.circuitLabel, lane: lane.lane })}
              </h6>
              <span className="text-xs text-muted-foreground">
                {t('analysis.laneImpact.laneMeta', {
                  count: lane.sessionCount,
                  best: formatTime(lane.bestSec),
                })}
              </span>
            </div>

            {lane.bestChange ? (
              <div className="flex items-start gap-2 rounded-md border border-green-500/30 bg-green-500/5 px-3 py-2 text-sm">
                <Trophy className="mt-0.5 size-4 shrink-0 text-green-600 dark:text-green-400" aria-hidden />
                <span>
                  {t('analysis.laneImpact.bestChange', {
                    change: lane.bestChange.diffs.map(describeDiff).join('; '),
                    delta: Math.abs(lane.bestChange.deltaSec).toFixed(3),
                  })}
                </span>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">{t('analysis.laneImpact.noImprovement')}</p>
            )}

            <div className="rounded-md border overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('analysis.laneImpact.dateCol')}</TableHead>
                    <TableHead>{t('analysis.laneImpact.changeCol')}</TableHead>
                    <TableHead className="text-right">{t('analysis.laneImpact.beforeCol')}</TableHead>
                    <TableHead className="text-right">{t('analysis.laneImpact.afterCol')}</TableHead>
                    <TableHead className="text-right">{t('analysis.laneImpact.deltaCol')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lane.changes.map((c, idx) => (
                    <TableRow
                      key={`${lane.key}-${idx}`}
                      className={cn(c === lane.bestChange && 'bg-green-50 dark:bg-green-950/30')}
                    >
                      <TableCell className="whitespace-nowrap text-sm">{formatDate(c.date)}</TableCell>
                      <TableCell className="text-sm">
                        {c.diffs.length ? (
                          <ul className="space-y-0.5">
                            {c.diffs.map((d) => (
                              <li key={d.component_type}>{describeDiff(d)}</li>
                            ))}
                          </ul>
                        ) : (
                          <span className="text-muted-foreground">{t('analysis.laneImpact.unknownChange')}</span>
                        )}
                        <span className="block text-xs text-muted-foreground mt-0.5">
                          {t('analysis.laneImpact.sessionsBeforeAfter', {
                            before: c.beforeSessions,
                            after: c.afterSessions,
                          })}
                        </span>
                      </TableCell>
                      <TableCell className="text-right font-mono text-sm">{formatTime(c.beforeSec)}</TableCell>
                      <TableCell className="text-right font-mono text-sm">{formatTime(c.afterSec)}</TableCell>
                      <TableCell className="text-right">
                        <Badge
                          className={cn('gap-1 font-mono', DIRECTION_STYLES[c.direction])}
                          title={t(`analysis.laneImpact.direction.${c.direction}`)}
                        >
                          <DirectionIcon direction={c.direction} />
                          {formatDelta(c.deltaSec)}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </section>
        ))}

        {lanesWithoutChanges > 0 && (
          <p className="text-xs text-muted-foreground">
            {t('analysis.laneImpact.lanesWithoutChanges', { count: lanesWithoutChanges })}
          </p>
        )}
        <p className="text-xs text-muted-foreground">{t('analysis.laneImpact.disclaimer')}</p>
      </CardContent>
    </Card>
  );
};

export default LaneChangeImpact;
