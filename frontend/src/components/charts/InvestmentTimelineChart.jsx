import React from 'react';
import { useTranslation } from 'react-i18next';
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { ChartContainer, ChartTooltip, ChartTooltipContent } from '../ui/chart';
import { formatCurrencyEur } from '../../utils/formatUtils';

const formatQuarter = (dateStr) => {
  const date = new Date(dateStr);
  if (Number.isNaN(date.getTime())) return String(dateStr || '');
  const quarter = Math.floor(date.getMonth() / 3) + 1;
  return `T${quarter} ${date.getFullYear()}`;
};

const formatCurrency = (value) =>
  formatCurrencyEur(value, { minimumFractionDigits: 0, maximumFractionDigits: 0 });

const InvestmentTimelineChart = ({ data }) => {
  const { t } = useTranslation('dashboard');
  const rows = Array.isArray(data) ? data : [];
  const config = { value: { label: t('charts.investmentTimeline.seriesLabel'), color: 'var(--chart-1)' } };

  return (
    <Card className="h-full shadow-sm">
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{t('charts.investmentTimeline.title')}</CardTitle>
        <CardDescription>{t('charts.investmentTimeline.desc')}</CardDescription>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">{t('charts.investmentTimeline.empty')}</p>
        ) : (
          <ChartContainer config={config} className="aspect-auto h-[260px] w-full">
            <AreaChart data={rows} margin={{ top: 8, left: 4, right: 12 }}>
              <defs>
                <linearGradient id="fillInvestment" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--color-value)" stopOpacity={0.4} />
                  <stop offset="95%" stopColor="var(--color-value)" stopOpacity={0.05} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis dataKey="date" tickFormatter={formatQuarter} tickLine={false} axisLine={false} tickMargin={8} minTickGap={24} />
              <YAxis tickFormatter={formatCurrency} tickLine={false} axisLine={false} width={72} />
              <ChartTooltip
                content={
                  <ChartTooltipContent
                    indicator="line"
                    labelFormatter={(_v, payload) => {
                      const row = payload?.[0]?.payload;
                      if (!row) return null;
                      return row.endDate
                        ? `${formatQuarter(row.date)} – ${formatQuarter(row.endDate)}`
                        : formatQuarter(row.date);
                    }}
                    formatter={(value) => (
                      <span className="text-muted-foreground">
                        {t('charts.investmentTimeline.totalValue', { value: formatCurrency(value) })}
                      </span>
                    )}
                    footer={(row) =>
                      row?.vehicles?.length ? (
                        <div className="mt-1 space-y-0.5 border-t border-border/50 pt-1.5">
                          <p className="text-muted-foreground">{t('charts.investmentTimeline.vehiclesInQuarter')}</p>
                          {row.vehicles.slice(0, 5).map((v, i) => (
                            // eslint-disable-next-line react/no-array-index-key
                            <p key={i}>
                              {v.manufacturer} {v.model}: {formatCurrency(v.price)}
                            </p>
                          ))}
                          {row.vehicles.length > 5 ? (
                            <p className="text-muted-foreground">+{row.vehicles.length - 5}</p>
                          ) : null}
                        </div>
                      ) : null
                    }
                  />
                }
              />
              <Area
                dataKey="value"
                type="monotone"
                stroke="var(--color-value)"
                strokeWidth={2}
                fill="url(#fillInvestment)"
                isAnimationActive={false}
              />
            </AreaChart>
          </ChartContainer>
        )}
      </CardContent>
    </Card>
  );
};

export default InvestmentTimelineChart;
