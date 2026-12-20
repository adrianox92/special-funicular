import React from 'react';
import { useTranslation } from 'react-i18next';
import { Bar, BarChart, LabelList, XAxis, YAxis } from 'recharts';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { ChartContainer, ChartTooltip, ChartTooltipContent } from '../ui/chart';

/**
 * Barras horizontales «nombre → nº de vehículos (%)». Base de los gráficos por marca y por tienda.
 */
const DistributionBarChart = ({ data, title, description, emptyText, color = 'var(--chart-1)', maxItems = 8 }) => {
  const { t } = useTranslation('dashboard');

  const rows = Array.isArray(data) ? data.filter((item) => Number(item?.value) > 0) : [];
  const total = rows.reduce((sum, item) => sum + Number(item.value), 0);
  const chartData = rows
    .map((item) => ({
      name: item.name,
      value: Number(item.value),
      percentage: total > 0 ? ((Number(item.value) / total) * 100).toFixed(1) : '0.0',
    }))
    .sort((a, b) => b.value - a.value)
    .slice(0, maxItems);

  const config = { value: { label: t('charts.common.vehicles'), color } };
  const height = Math.max(160, chartData.length * 36 + 24);

  return (
    <Card className="h-full shadow-sm">
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{title}</CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>
      <CardContent>
        {chartData.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">{emptyText}</p>
        ) : (
          <ChartContainer config={config} className="aspect-auto w-full" style={{ height }}>
            <BarChart data={chartData} layout="vertical" margin={{ left: 4, right: 56, top: 0, bottom: 0 }}>
              <XAxis type="number" dataKey="value" hide allowDecimals={false} />
              <YAxis
                type="category"
                dataKey="name"
                width={110}
                tickLine={false}
                axisLine={false}
                tickMargin={8}
                tickFormatter={(v) => (String(v).length > 16 ? `${String(v).slice(0, 15)}…` : v)}
              />
              <ChartTooltip
                cursor={false}
                content={
                  <ChartTooltipContent
                    hideIndicator
                    formatter={(value, _name, item) => (
                      <span className="text-muted-foreground">
                        {t('charts.common.vehiclesTooltip', { value, percentage: item.payload.percentage })}
                      </span>
                    )}
                  />
                }
              />
              <Bar dataKey="value" fill="var(--color-value)" radius={4} isAnimationActive={false}>
                <LabelList
                  dataKey="value"
                  position="right"
                  offset={8}
                  className="fill-foreground"
                  fontSize={12}
                  formatter={(v) => v}
                />
              </Bar>
            </BarChart>
          </ChartContainer>
        )}
      </CardContent>
    </Card>
  );
};

export default DistributionBarChart;
