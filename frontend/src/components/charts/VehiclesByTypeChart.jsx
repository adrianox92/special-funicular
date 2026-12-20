import React from 'react';
import { useTranslation } from 'react-i18next';
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
} from '../ui/chart';

const VehiclesByTypeChart = ({ data }) => {
  const { t } = useTranslation('dashboard');

  const rows = Array.isArray(data) ? data : [];
  const sortedData = [...rows].sort((a, b) => (b.total || 0) - (a.total || 0));

  const config = {
    modified: { label: t('charts.common.modified'), color: 'var(--chart-1)' },
    stock: { label: t('charts.common.stock'), color: 'var(--chart-2)' },
  };

  return (
    <Card className="h-full shadow-sm">
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{t('charts.byType.title')}</CardTitle>
      </CardHeader>
      <CardContent>
        {sortedData.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">{t('charts.byType.empty')}</p>
        ) : (
          <ChartContainer config={config} className="aspect-auto h-[280px] w-full">
            <BarChart data={sortedData} margin={{ top: 8, left: -16, right: 8 }}>
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis
                dataKey="type"
                tickLine={false}
                axisLine={false}
                tickMargin={8}
                interval={0}
                tickFormatter={(v) => (String(v).length > 12 ? `${String(v).slice(0, 11)}…` : v)}
              />
              <YAxis allowDecimals={false} tickLine={false} axisLine={false} />
              <ChartTooltip content={<ChartTooltipContent />} />
              <ChartLegend content={<ChartLegendContent />} />
              <Bar dataKey="modified" stackId="a" fill="var(--color-modified)" radius={[0, 0, 4, 4]} isAnimationActive={false} />
              <Bar dataKey="stock" stackId="a" fill="var(--color-stock)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </ChartContainer>
        )}
      </CardContent>
    </Card>
  );
};

export default VehiclesByTypeChart;
