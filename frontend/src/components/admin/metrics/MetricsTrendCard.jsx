import React, { useState } from 'react';
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card';
import { ChartContainer, ChartTooltip, ChartTooltipContent } from '../../ui/chart';
import { Tabs, TabsList, TabsTrigger } from '../../ui/tabs';
import { formatBucket } from '../../../utils/platformMetrics';

const METRICS = [
  { key: 'users_active', label: 'Usuarios activos' },
  { key: 'users_new', label: 'Usuarios nuevos' },
  { key: 'vehicles_new', label: 'Coches' },
  { key: 'sessions', label: 'Sesiones' },
];

const BUCKET_TEXT = { day: 'Por día', week: 'Por semana', month: 'Por mes' };

/** Una medida cada vez: coches y usuarios no comparten escala. */
export default function MetricsTrendCard({ series = [], bucket }) {
  const [metric, setMetric] = useState('users_active');
  const { label } = METRICS.find((m) => m.key === metric);
  const empty = series.every((point) => !point[metric]);

  return (
    <Card className="min-w-0">
      <CardHeader className="flex flex-col gap-3 space-y-0 lg:flex-row lg:items-start lg:justify-between">
        <div className="space-y-1">
          <CardTitle className="text-base">Evolución</CardTitle>
          <CardDescription>{BUCKET_TEXT[bucket]}. La última barra puede estar a medias.</CardDescription>
        </div>
        <Tabs value={metric} onValueChange={setMetric}>
          <TabsList className="h-auto flex-wrap justify-start" aria-label="Medida">
            {METRICS.map((m) => (
              <TabsTrigger key={m.key} value={m.key}>
                {m.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </CardHeader>
      <CardContent>
        {empty ? (
          <p className="py-16 text-center text-sm text-muted-foreground">Sin actividad en este periodo.</p>
        ) : (
          <ChartContainer
            config={{ [metric]: { label, color: 'var(--chart-1)' } }}
            className="aspect-auto h-64 w-full"
            role="img"
            aria-label={`${label}, ${BUCKET_TEXT[bucket]?.toLowerCase()}`}
          >
            <BarChart data={series} margin={{ left: 0, right: 8, top: 8 }}>
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis
                dataKey="date"
                tickLine={false}
                axisLine={false}
                tickMargin={8}
                minTickGap={24}
                tickFormatter={(day) => formatBucket(day, bucket)}
              />
              <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={36} />
              <ChartTooltip
                content={
                  <ChartTooltipContent
                    labelFormatter={(_, payload) => formatBucket(payload?.[0]?.payload?.date, bucket, { long: true })}
                  />
                }
              />
              <Bar
                dataKey={metric}
                fill={`var(--color-${metric})`}
                radius={[4, 4, 0, 0]}
                maxBarSize={32}
                isAnimationActive={false}
              />
            </BarChart>
          </ChartContainer>
        )}
      </CardContent>
    </Card>
  );
}
