import React from 'react';
import { Bar, BarChart, CartesianGrid, LabelList, XAxis, YAxis } from 'recharts';
import { formatNumber } from '../../../utils/platformMetrics';
import { priceBandShares } from '../../../utils/slotIntelligence';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card';
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent } from '../../ui/chart';

const CONFIG = {
  paid: { label: 'Pagado por los usuarios', color: 'var(--chart-1)' },
  shop: { label: 'A la venta en tiendas', color: 'var(--chart-2)' },
};
const COUNT_KEY = { paid: 'paidCount', shop: 'shopCount' };
const share = (value) => (value > 0 ? `${Math.round(value) || '<1'}\u00a0%` : '');

export default function PriceBandsCard({ bands }) {
  const data = priceBandShares(bands);
  const empty = data.every((band) => !band.paidCount && !band.shopCount);
  return (
    <Card className="min-w-0 lg:col-span-2">
      <CardHeader>
        <CardTitle className="text-base">Cuánto cuesta un coche</CardTitle>
        <CardDescription>
          Reparto por precio de los coches del garaje y de los modelos que hay ahora en tiendas, cada uno sobre su total.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {empty ? (
          <p className="py-16 text-center text-sm text-muted-foreground">Todavía no hay precios.</p>
        ) : (
          <ChartContainer
            config={CONFIG}
            className="aspect-auto h-80 w-full"
            role="img"
            aria-label={`Porcentaje por tramo de precio. ${data
              .map((b) => `${b.label}: pagado ${share(b.paid) || '0 %'}, en tienda ${share(b.shop) || '0 %'}`)
              .join('; ')}`}
          >
            <BarChart data={data} layout="vertical" barGap={2} margin={{ left: 0, right: 36, top: 0, bottom: 0 }}>
              <CartesianGrid horizontal={false} stroke="var(--border)" />
              <XAxis type="number" hide />
              <YAxis type="category" dataKey="label" tickLine={false} axisLine={false} width={84} />
              <ChartTooltip
                content={
                  <ChartTooltipContent
                    formatter={(value, name, item) =>
                      `${CONFIG[name].label}: ${share(value) || '0 %'} (${formatNumber(item.payload[COUNT_KEY[name]])})`
                    }
                  />
                }
              />
              <ChartLegend content={<ChartLegendContent />} />
              {Object.keys(CONFIG).map((key) => (
                <Bar key={key} dataKey={key} fill={`var(--color-${key})`} radius={[0, 4, 4, 0]} maxBarSize={14} isAnimationActive={false}>
                  <LabelList dataKey={key} position="right" formatter={share} className="fill-foreground" fontSize={11} />
                </Bar>
              ))}
            </BarChart>
          </ChartContainer>
        )}
      </CardContent>
    </Card>
  );
}
