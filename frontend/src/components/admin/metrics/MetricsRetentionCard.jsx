import React from 'react';
import { CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } from 'recharts';
import { Badge } from '../../ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card';
import { ChartContainer, ChartTooltip, ChartTooltipContent } from '../../ui/chart';
import { formatBucket, formatPercent, percent } from '../../../utils/platformMetrics';
import MetricsBarList from './MetricsBarList';

const CONFIG = { pct: { label: 'Usuarios con sesión en 30 días', color: 'var(--chart-1)' } };

/** Hasta dónde llega cada usuario y si la retención se acerca al objetivo. */
export default function MetricsRetentionCard({ funnel = {}, trend = [], goal = {} }) {
  const target = goal.target_min_pct ?? 8;
  const now = percent(funnel.with_session_30d, funnel.registered);
  const points = trend.map((p) => ({ ...p, pct: percent(p.with_session_30d, p.registered) }));
  const steps = [
    { key: 'registered', label: 'Registrados' },
    { key: 'with_vehicle', label: 'Con algún coche' },
    { key: 'with_session', label: 'Con alguna sesión' },
    { key: 'with_session_30d', label: 'Con sesión en los últimos 30 días' },
  ].map((step) => ({
    ...step,
    value: funnel[step.key] ?? 0,
    detail: step.key === 'registered' ? null : formatPercent(percent(funnel[step.key], funnel.registered)),
  }));

  return (
    <Card className="min-w-0">
      <CardHeader className="flex flex-col gap-2 space-y-0 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <CardTitle className="text-base">Del registro a la pista</CardTitle>
          <CardDescription>Todos los usuarios a día de hoy. No depende del periodo.</CardDescription>
        </div>
        <Badge variant={now >= target ? 'default' : 'secondary'} className="self-start">
          {now >= target ? 'En objetivo' : 'Por debajo del objetivo'}
        </Badge>
      </CardHeader>
      <CardContent className="grid gap-8 lg:grid-cols-2">
        <MetricsBarList rows={steps} max={funnel.registered} />
        <div className="min-w-0 space-y-3">
          <div>
            <p className="text-2xl font-bold tabular-nums">{formatPercent(now)}</p>
            <p className="text-xs text-muted-foreground">
              de los registrados ha rodado en los últimos 30 días. Objetivo: {target}–{goal.target_max_pct ?? 10} %.
            </p>
          </div>
          <ChartContainer
            config={CONFIG}
            className="aspect-auto h-40 w-full"
            role="img"
            aria-label="Retención a 30 días en las últimas 12 semanas"
          >
            <LineChart data={points} margin={{ left: 0, right: 12, top: 12 }}>
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis
                dataKey="date"
                tickLine={false}
                axisLine={false}
                tickMargin={8}
                minTickGap={32}
                tickFormatter={(day) => formatBucket(day, 'day')}
              />
              <YAxis
                tickLine={false}
                axisLine={false}
                width={40}
                allowDecimals={false}
                domain={[0, (max) => Math.ceil(Math.max(max, target) + 1)]}
                tickFormatter={(v) => `${v} %`}
              />
              <ReferenceLine
                y={target}
                stroke="var(--muted-foreground)"
                strokeDasharray="4 4"
                label={{ value: `Objetivo ${target} %`, position: 'insideTopLeft', fill: 'var(--muted-foreground)', fontSize: 11 }}
              />
              <ChartTooltip
                content={
                  <ChartTooltipContent
                    labelFormatter={(_, payload) => formatBucket(payload?.[0]?.payload?.date, 'day', { long: true })}
                    formatter={(value, _name, item) => (
                      <span>
                        <span className="font-medium">{formatPercent(value)}</span>{' '}
                        <span className="text-muted-foreground">
                          ({item.payload.with_session_30d} de {item.payload.registered})
                        </span>
                      </span>
                    )}
                  />
                }
              />
              <Line dataKey="pct" stroke="var(--color-pct)" strokeWidth={2} dot={false} activeDot={{ r: 4 }} isAnimationActive={false} />
            </LineChart>
          </ChartContainer>
        </div>
      </CardContent>
    </Card>
  );
}
