import React from 'react';
import { BookOpen, Car, Search, Store, Wallet } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { formatNumber, formatPercent, percent } from '../../../utils/platformMetrics';
import { formatMoney, plural } from '../../../utils/slotIntelligence';
import { Card, CardContent, CardDescription, CardHeader } from '../../ui/card';
import { MetricsChange } from '../metrics/MetricsKpiCards';

export default function IntelligenceKpiCards({ kpis }) {
  const cards = [
    {
      key: 'vehicles_new',
      label: 'Coches añadidos',
      icon: Car,
      value: formatNumber(kpis.vehicles_new?.current ?? 0),
      change: kpis.vehicles_new,
      note: `${formatNumber(kpis.vehicles)} en total, de ${plural(kpis.users, 'usuario', 'usuarios')}`,
    },
    {
      key: 'watches',
      label: 'Búsquedas «Lo busco»',
      icon: Search,
      value: formatNumber(kpis.watches),
      note: `${plural(kpis.watches_new, 'nueva', 'nuevas')} en el periodo. ${formatNumber(kpis.watches_no_shop)} sin ninguna tienda`,
    },
    {
      key: 'paid',
      label: 'Precio pagado',
      icon: Wallet,
      value: formatMoney(kpis.paid_median),
      note: kpis.paid_n
        ? `La mitad, entre ${formatMoney(kpis.paid_p25)} y ${formatMoney(kpis.paid_p75)}. ${plural(kpis.paid_n, 'coche con precio', 'coches con precio')}`
        : 'Ningún coche tiene precio',
    },
    {
      key: 'shop',
      label: 'Precio en tienda',
      icon: Store,
      value: formatMoney(kpis.shop_median),
      note: plural(kpis.cars_in_shops, 'modelo a la venta', 'modelos a la venta'),
    },
    {
      key: 'coverage',
      label: 'Catálogo con dueño',
      icon: BookOpen,
      value: formatPercent(percent(kpis.cars_with_owner, kpis.catalog_items)),
      note: `${formatNumber(kpis.cars_with_owner)} de ${formatNumber(kpis.catalog_items)} fichas`,
    },
  ];
  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
      {cards.map(({ key, label, icon: Icon, value, change, note }, i) => (
        <Card key={key} className={cn('min-w-0', i === 0 && 'col-span-2 lg:col-span-1')} data-testid={`kpi-${key}`}>
          <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0 p-4 pb-2">
            <CardDescription className="text-xs font-medium">{label}</CardDescription>
            <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          </CardHeader>
          <CardContent className="space-y-1 p-4 pt-0">
            <p className="text-2xl font-bold tabular-nums">{value}</p>
            {change && <MetricsChange values={change} />}
            <p className="text-xs text-muted-foreground">{note}</p>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
