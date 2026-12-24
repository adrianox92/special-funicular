import React from 'react';
import { ArrowDownRight, ArrowUpRight, Car, Minus, Timer, Trophy, UserCheck, UserPlus } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader } from '../../ui/card';
import { cn } from '../../../lib/utils';
import { describeChange, formatNumber } from '../../../utils/platformMetrics';

const KPIS = [
  { key: 'users_active', label: 'Usuarios activos', icon: UserCheck, note: 'Han añadido un coche, guardado una sesión o creado una competición' },
  { key: 'users_new', label: 'Usuarios nuevos', icon: UserPlus, total: 'users' },
  { key: 'vehicles_new', label: 'Coches añadidos', icon: Car, total: 'vehicles' },
  { key: 'sessions', label: 'Sesiones guardadas', icon: Timer, total: 'sessions' },
  { key: 'competitions_new', label: 'Competiciones creadas', icon: Trophy, total: 'competitions' },
];

/** Diferencia con el periodo anterior, con flecha y la cifra de antes. */
export function MetricsChange({ values }) {
  const { direction, text } = describeChange(values);
  const Icon = direction > 0 ? ArrowUpRight : direction < 0 ? ArrowDownRight : Minus;
  return (
    <p className="flex items-center gap-1 text-xs text-muted-foreground">
      <span
        className={cn(
          'inline-flex items-center gap-0.5 font-medium',
          direction > 0 && 'text-emerald-700 dark:text-emerald-400',
          direction < 0 && 'text-destructive',
        )}
      >
        <Icon className="size-3.5" aria-hidden />
        {text}
      </span>
      <span>antes {formatNumber(values?.previous ?? 0)}</span>
    </p>
  );
}

export default function MetricsKpiCards({ kpis = {}, totals = {} }) {
  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
      {KPIS.map(({ key, label, icon: Icon, total, note }, i) => (
        <Card key={key} className={cn('min-w-0', i === 0 && 'col-span-2 lg:col-span-1')} data-testid={`kpi-${key}`}>
          <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0 p-4 pb-2">
            <CardDescription className="text-xs font-medium">{label}</CardDescription>
            <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          </CardHeader>
          <CardContent className="space-y-1 p-4 pt-0">
            <p className="text-2xl font-bold tabular-nums">{formatNumber(kpis[key]?.current ?? 0)}</p>
            <MetricsChange values={kpis[key]} />
            <p className="text-xs text-muted-foreground">{note || `${formatNumber(totals[total])} en total`}</p>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
