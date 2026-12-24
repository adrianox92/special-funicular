import React from 'react';
import { formatNumber } from '../../../utils/platformMetrics';
import { formatMoney, plural, RARITY } from '../../../utils/slotIntelligence';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card';
import MetricsBarList from '../metrics/MetricsBarList';
import CarRankCard from './CarRankCard';
import IntelligenceKpiCards from './IntelligenceKpiCards';
import PriceBandsCard from './PriceBandsCard';

/** `onSeeCars({ view, sort })` abre la pestaña Coches con ese filtro. */
export default function IntelligenceOverviewTab({ overview, onOpenCar, onSeeCars }) {
  const { kpis, rarity } = overview;
  return (
    <div className="space-y-6">
      <IntelligenceKpiCards kpis={kpis} />
      <div className="grid gap-6 lg:grid-cols-2">
        <CarRankCard
          title="En alza"
          description="Los que más usuarios han metido en su garaje en el periodo."
          cars={overview.rising}
          figure={(car) => ({
            value: `+${formatNumber(car.new_owners)}`,
            detail: plural(car.owners, 'dueño', 'dueños'),
          })}
          empty="Nadie ha añadido coches con ficha en este periodo."
          onOpenCar={onOpenCar}
          onSeeAll={() => onSeeCars({ sort: 'new_owners' })}
        />
        <CarRankCard
          title="Se buscan y no hay tienda"
          description={
            kpis.watches_affordable > 0
              ? `Nadie los tiene en stock. Aparte, ${plural(kpis.watches_affordable, 'búsqueda ya tiene', 'búsquedas ya tienen')} una oferta dentro de su precio máximo.`
              : 'Están en «Lo busco» y ninguna tienda conectada los tiene en stock.'
          }
          cars={overview.unmet}
          figure={(car) => ({
            value: plural(car.seekers, 'lo busca', 'lo buscan'),
            detail: car.seek_max == null ? '' : `hasta ${formatMoney(car.seek_max)}`,
          })}
          empty="Todo lo que se busca está en alguna tienda."
          onOpenCar={onOpenCar}
          onSeeAll={() => onSeeCars({ view: 'wanted_no_shop', sort: 'seekers' })}
        />
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <PriceBandsCard bands={overview.price_bands} />
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle className="text-base">Rareza</CardTitle>
            <CardDescription>Fichas del catálogo según cuántos usuarios tienen el coche.</CardDescription>
          </CardHeader>
          <CardContent>
            <MetricsBarList rows={RARITY.map(({ key, label }) => ({ key, label, value: rarity[key] ?? 0 }))} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
