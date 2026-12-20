import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { BarChart3, ChevronDown, ChevronRight, Flag, GitCompare } from 'lucide-react';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Separator } from '../ui/separator';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table';
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs';
import { cn } from '../../lib/utils';
import { formatGap, formatLapTime, hasLapData } from '../../utils/timingsListModel';
import {
  formatSessionDateTime,
  formatShortDate,
  OriginBadge,
  PositionBadge,
  SessionActionsMenu,
  TrendIndicator,
} from './timingsShared';

function formatSpeed(session) {
  if (session.avg_speed_kmh == null) return '—';
  const real = `${Number(session.avg_speed_kmh).toFixed(1)} km/h`;
  return session.avg_speed_scale_kmh != null
    ? { real, scale: `(${Number(session.avg_speed_scale_kmh).toFixed(0)} eq.)` }
    : { real, scale: '' };
}

function formatVoltage(v) {
  if (v == null || v === '') return '—';
  const n = Number(v);
  return Number.isFinite(n) ? `${n.toFixed(2)} V` : '—';
}

/** Botón principal de una combinación: Comparar (≥2 sesiones) o Análisis (si hay vueltas). */
export function ComboPrimaryAction({ combo, actions, className }) {
  const { t } = useTranslation('timings');
  if (combo.sessions.length >= 2) {
    return (
      <Button type="button" variant="ghost" size="sm" className={cn('h-8 px-2', className)} onClick={() => actions.openCompare(combo.sessions)}>
        <GitCompare className="mr-1 size-4" />
        {t('list.actions.compare')}
      </Button>
    );
  }
  if (hasLapData(combo.best)) {
    return (
      <Button type="button" variant="ghost" size="sm" className={cn('h-8 px-2', className)} onClick={() => actions.openAnalysis(combo.best)}>
        <BarChart3 className="mr-1 size-4" />
        {t('list.actions.analysis')}
      </Button>
    );
  }
  return null;
}

export function ComboHistoryTable({ combo, actions }) {
  const { t } = useTranslation('timings');
  return (
    <div className="overflow-x-auto rounded-md border bg-background">
      <Table>
        <TableHeader>
          <TableRow className="text-xs">
            <TableHead className="h-8">{t('list.col.date')}</TableHead>
            <TableHead className="h-8">{t('list.col.origin')}</TableHead>
            <TableHead className="h-8 text-right">{t('list.col.bestLap')}</TableHead>
            <TableHead className="h-8 text-right">{t('list.col.total')}</TableHead>
            <TableHead className="h-8 text-right">{t('list.col.avgSpeed')}</TableHead>
            <TableHead className="h-8 text-right">{t('list.col.voltage')}</TableHead>
            <TableHead className="h-8 w-[150px] text-right">
              <span className="sr-only">{t('list.col.actions')}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {combo.sessions.map((s) => {
            const speed = formatSpeed(s);
            return (
              <TableRow key={s.id} className="text-sm">
                <TableCell className="py-2 whitespace-nowrap">{formatSessionDateTime(s.timing_date)}</TableCell>
                <TableCell className="py-2">
                  <OriginBadge recordedFrom={s.recorded_from} />
                </TableCell>
                <TableCell className="py-2 text-right font-mono whitespace-nowrap">
                  {s.id === combo.best.id && combo.sessions.length > 1 && (
                    <Badge className="mr-2 text-[10px]">{t('list.best')}</Badge>
                  )}
                  {formatLapTime(s.best_lap_time)}
                </TableCell>
                <TableCell className="py-2 text-right font-mono">{formatLapTime(s.total_time)}</TableCell>
                <TableCell className="py-2 text-right tabular-nums whitespace-nowrap">
                  {typeof speed === 'string' ? speed : (
                    <>
                      {speed.real} <span className="text-muted-foreground">{speed.scale}</span>
                    </>
                  )}
                </TableCell>
                <TableCell className="py-2 text-right tabular-nums">{formatVoltage(s.supply_voltage_volts)}</TableCell>
                <TableCell className="py-2 text-right whitespace-nowrap">
                  {hasLapData(s) && (
                    <Button type="button" variant="ghost" size="sm" className="h-7 px-2" onClick={() => actions.openAnalysis(s)}>
                      <BarChart3 className="mr-1 size-3.5" />
                      {t('list.actions.analysis')}
                    </Button>
                  )}
                  <SessionActionsMenu session={s} actions={actions} hideAnalysis />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

/**
 * Una tarjeta por circuito: clasificación de combinaciones coche/carril/vueltas.
 * Escritorio: tabla con filas desplegables. Móvil: lista compacta que abre la hoja de detalle.
 */
export default function CircuitRankingCard({ section, actions, onOpenCombo }) {
  const { t } = useTranslation('timings');
  const [lane, setLane] = useState('all');
  const [expanded, setExpanded] = useState(() => new Set());

  const combos = useMemo(
    () => (lane === 'all' ? section.combos : section.combos.filter((c) => c.lane === lane)),
    [section.combos, lane],
  );

  const toggle = (key) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const laneCount = section.num_lanes || section.lanes.length;
  const record = section.record;

  return (
    <Card className="shadow-sm">
      <CardHeader className="flex flex-col gap-3 space-y-0 p-4 pb-3 sm:flex-row sm:items-start sm:justify-between md:p-6 md:pb-3">
        <div className="min-w-0">
          <CardTitle className="flex items-center gap-2 text-base md:text-lg">
            <Flag className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className="truncate">{section.name}</span>
          </CardTitle>
          <CardDescription className="text-xs md:text-sm">
            {laneCount ? `${t('list.lanesCount', { count: laneCount })} · ` : ''}
            {t('list.circuitMeta', { count: section.combos.length })}
            {record && (
              <>
                {' · '}
                {t('list.record')} <span className="font-mono text-foreground">{formatLapTime(record.best_lap_time)}</span>
              </>
            )}
          </CardDescription>
        </div>
        {section.lanes.length > 1 && (
          <Tabs value={lane} onValueChange={setLane} className="shrink-0">
            <TabsList className="h-8">
              <TabsTrigger value="all" className="px-2.5 text-xs">
                {t('list.allLanes')}
              </TabsTrigger>
              {section.lanes.map((l) => (
                <TabsTrigger key={l} value={l} className="px-2.5 text-xs">
                  {t('list.laneShort', { lane: l })}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        )}
      </CardHeader>

      {/* Escritorio */}
      <CardContent className="hidden pt-0 md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
                <span className="sr-only">{t('list.actions.expand')}</span>
              </TableHead>
              <TableHead className="w-12">{t('list.col.position')}</TableHead>
              <TableHead>{t('list.col.vehicle')}</TableHead>
              <TableHead>{t('list.col.lane')}</TableHead>
              <TableHead>{t('list.col.laps')}</TableHead>
              <TableHead className="text-right">{t('list.col.bestLap')}</TableHead>
              <TableHead className="text-right">{t('list.col.bestTotal')}</TableHead>
              <TableHead className="text-right">{t('list.col.gap')}</TableHead>
              <TableHead className="text-right">{t('list.col.lastSession')}</TableHead>
              <TableHead className="text-right">{t('list.col.sessions')}</TableHead>
              <TableHead className="w-[170px] text-right">
                <span className="sr-only">{t('list.col.actions')}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {combos.map((c) => {
              const open = expanded.has(c.key);
              return (
                <React.Fragment key={c.key}>
                  <TableRow className={cn(open && 'border-b-0 bg-muted/40 hover:bg-muted/40')}>
                    <TableCell className="py-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        onClick={() => toggle(c.key)}
                        aria-expanded={open}
                        title={open ? t('list.actions.collapse') : t('list.actions.expand')}
                      >
                        {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                      </Button>
                    </TableCell>
                    <TableCell className="py-2">
                      <PositionBadge position={c.position} />
                    </TableCell>
                    <TableCell className="py-2 font-medium">
                      <Link to={`/vehicles/${c.vehicle_id}`} className="text-primary hover:underline">
                        {c.vehicle_label}
                      </Link>
                    </TableCell>
                    <TableCell className="py-2">
                      {c.lane ? <Badge variant="outline">{t('lane', { lane: c.lane })}</Badge> : <span className="text-muted-foreground">—</span>}
                    </TableCell>
                    <TableCell className="py-2">
                      {c.laps ? <Badge variant="secondary">{t('list.lapsShort', { count: c.laps })}</Badge> : <span className="text-muted-foreground">—</span>}
                    </TableCell>
                    <TableCell className="py-2 text-right">
                      <div className="font-mono text-base font-semibold">{formatLapTime(c.best.best_lap_time)}</div>
                      <div className="text-[11px] text-muted-foreground">{formatShortDate(c.best.timing_date)}</div>
                    </TableCell>
                    <TableCell className="py-2 text-right font-mono text-sm">
                      {c.bestTotal ? formatLapTime(c.bestTotal.total_time) : '—'}
                    </TableCell>
                    <TableCell className="py-2 text-right font-mono text-sm text-muted-foreground">
                      {c.gapToLeader == null ? '—' : formatGap(c.gapToLeader)}
                    </TableCell>
                    <TableCell className="py-2 text-right">
                      <div className="text-sm">{formatShortDate(c.last.timing_date)}</div>
                      <TrendIndicator value={c.trend} />
                    </TableCell>
                    <TableCell className="py-2 text-right tabular-nums">{c.sessions.length}</TableCell>
                    <TableCell className="py-2 text-right whitespace-nowrap">
                      <ComboPrimaryAction combo={c} actions={actions} />
                      <SessionActionsMenu session={c.best} actions={actions} />
                    </TableCell>
                  </TableRow>
                  {open && (
                    <TableRow className="bg-muted/40 hover:bg-muted/40">
                      <TableCell colSpan={11} className="pb-4 pl-14 pt-0">
                        <ComboHistoryTable combo={c} actions={actions} />
                      </TableCell>
                    </TableRow>
                  )}
                </React.Fragment>
              );
            })}
          </TableBody>
        </Table>
      </CardContent>

      {/* Móvil */}
      <CardContent className="p-0 md:hidden">
        {combos.map((c, i) => (
          <React.Fragment key={c.key}>
            {i > 0 && <Separator />}
            <button
              type="button"
              className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/40 active:bg-muted/60"
              onClick={() => onOpenCombo(c)}
            >
              <PositionBadge position={c.position} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{c.vehicle_label}</div>
                <div className="truncate text-xs text-muted-foreground">
                  {[
                    c.lane ? t('list.laneShort', { lane: c.lane }) : null,
                    c.laps ? t('list.lapsShort', { count: c.laps }) : null,
                    t('list.sessions', { count: c.sessions.length }),
                    formatShortDate(c.last.timing_date),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              </div>
              <div className="text-right">
                <div className="font-mono text-base font-semibold">{formatLapTime(c.best.best_lap_time)}</div>
                <div className="font-mono text-[11px] text-muted-foreground">
                  {c.gapToLeader == null ? <TrendIndicator value={c.trend} /> : formatGap(c.gapToLeader)}
                </div>
              </div>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </button>
          </React.Fragment>
        ))}
      </CardContent>
    </Card>
  );
}
