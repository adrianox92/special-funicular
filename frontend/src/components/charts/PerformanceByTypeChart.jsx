import React from 'react';
import { useTranslation } from 'react-i18next';
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { ChartContainer, ChartTooltip, ChartTooltipContent } from '../ui/chart';

const formatTime = (seconds) => {
  const s = Number(seconds) || 0;
  const minutes = Math.floor(s / 60);
  const remainingSeconds = (s % 60).toFixed(2);
  return minutes > 0 ? `${minutes}:${remainingSeconds.padStart(5, '0')}` : remainingSeconds;
};

const PerformanceByTypeChart = ({ data = {} }) => {
  const { t } = useTranslation('dashboard');

  const chartData = Object.entries(data || {})
    .map(([type, stats]) => {
      const validVehicles = (stats?.vehicles || []).filter(
        (v) => v.best_time !== undefined && v.best_time !== null,
      );
      if (!validVehicles.length) return null;
      const averageTime = validVehicles.reduce((sum, v) => sum + Number(v.best_time), 0) / validVehicles.length;
      return {
        type,
        averageTime: Number(averageTime.toFixed(2)),
        count: validVehicles.length,
        vehicles: [...validVehicles].sort((a, b) => a.best_time - b.best_time),
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.averageTime - b.averageTime);

  const config = { averageTime: { label: t('charts.performanceByType.axisAvgTime'), color: 'var(--chart-3)' } };

  return (
    <Card className="h-full shadow-sm">
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{t('charts.performanceByType.title')}</CardTitle>
        <CardDescription>{t('charts.performanceByType.desc')}</CardDescription>
      </CardHeader>
      <CardContent>
        {chartData.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">{t('charts.performanceByType.empty')}</p>
        ) : (
          <ChartContainer config={config} className="aspect-auto h-[260px] w-full">
            <BarChart data={chartData} margin={{ top: 8, left: -8, right: 8 }}>
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis dataKey="type" tickLine={false} axisLine={false} tickMargin={8} interval={0} />
              <YAxis tickFormatter={formatTime} tickLine={false} axisLine={false} width={48} />
              <ChartTooltip
                cursor={false}
                content={
                  <ChartTooltipContent
                    formatter={(value) => (
                      <span className="text-muted-foreground">
                        {t('charts.performanceByType.avgTime', { time: formatTime(value) })}
                      </span>
                    )}
                    footer={(row) => (
                      <div className="mt-1 space-y-0.5 border-t border-border/50 pt-1.5">
                        <p className="text-muted-foreground">
                          {t('charts.performanceByType.vehiclesAnalyzed', { count: row.count })}
                        </p>
                        {row.vehicles.slice(0, 3).map((v) => (
                          <p key={`${v.manufacturer}-${v.model}-${v.best_time}`} className="font-mono">
                            {v.manufacturer} {v.model}: {formatTime(v.best_time)}
                          </p>
                        ))}
                      </div>
                    )}
                  />
                }
              />
              <Bar dataKey="averageTime" fill="var(--color-averageTime)" radius={4} isAnimationActive={false} />
            </BarChart>
          </ChartContainer>
        )}
      </CardContent>
    </Card>
  );
};

export default PerformanceByTypeChart;
