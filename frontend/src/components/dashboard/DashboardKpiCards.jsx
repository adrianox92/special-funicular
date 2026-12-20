import React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Car, ChevronRight, Euro, TrendingUp, Trophy } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader } from '../ui/card';
import { badgeVariants } from '../ui/badge';
import { cn } from '../../lib/utils';
import { formatCurrencyEur, formatPercentEs } from '../../utils/formatUtils';

const KpiCard = ({ icon: Icon, label, value, to, linkLabel, testId, children }) => (
  <Card className="flex min-w-0 flex-col shadow-sm" data-testid={testId}>
    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
      <CardDescription className="text-xs font-medium uppercase tracking-wide">{label}</CardDescription>
      <Icon className="size-4 text-muted-foreground" aria-hidden />
    </CardHeader>
    <CardContent className="flex flex-1 flex-col gap-2">
      <p className="truncate text-2xl font-bold tabular-nums tracking-tight">{value}</p>
      <div className="flex-1 text-xs text-muted-foreground">{children}</div>
      {to ? (
        <Link
          to={to}
          className="inline-flex items-center gap-0.5 self-start text-xs font-medium text-foreground underline-offset-4 hover:underline"
        >
          {linkLabel}
          <ChevronRight className="size-3.5" aria-hidden />
        </Link>
      ) : null}
    </CardContent>
  </Card>
);

const FilterBadge = ({ to, children }) => (
  <Link to={to} className={cn(badgeVariants({ variant: 'secondary' }), 'font-medium')}>
    {children}
  </Link>
);

const DashboardKpiCards = ({ metrics }) => {
  const { t } = useTranslation('dashboard');
  const m = metrics || {};
  const increment = Number(m.averagePriceIncrement) || 0;
  const top = m.highestIncrementVehicle;
  const topName = top ? [top.manufacturer, top.model].filter(Boolean).join(' ') : null;

  const classification = [
    { key: 'modified', count: m.modifiedVehicles, to: '/vehicles?modified=Sí', label: t('kpi.modified') },
    { key: 'digital', count: m.digitalVehicles, to: '/vehicles?digital=Digital', label: t('kpi.digital') },
    { key: 'museo', count: m.museoVehicles, to: '/vehicles?filterMuseo=true', label: t('kpi.museo') },
    { key: 'taller', count: m.tallerVehicles, to: '/vehicles?filterTaller=true', label: t('kpi.taller') },
  ].filter((c) => Number(c.count) > 0);

  return (
    <section aria-labelledby="dash-kpi-heading" className="space-y-3" data-testid="dashboard-kpi-strip">
      <h2 id="dash-kpi-heading" className="text-lg font-semibold tracking-tight">
        {t('kpi.title')}
      </h2>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          icon={Car}
          label={t('kpi.vehicles')}
          value={m.totalVehicles ?? 0}
          to="/vehicles"
          linkLabel={t('kpi.openGarage')}
          testId="kpi-stat-vehicles"
        >
          {classification.length ? (
            <div className="flex flex-wrap gap-1">
              {classification.map((c) => (
                <FilterBadge key={c.key} to={c.to}>
                  {c.count} {c.label}
                </FilterBadge>
              ))}
            </div>
          ) : (
            t('kpi.allStock')
          )}
        </KpiCard>

        <KpiCard
          icon={Euro}
          label={t('kpi.invested')}
          value={formatCurrencyEur(m.totalInvestment)}
          testId="kpi-stat-investment"
        >
          <dl className="space-y-0.5">
            <div className="flex justify-between gap-2" data-testid="kpi-stat-purchases">
              <dt>{t('metrics.purchaseInvestment')}</dt>
              <dd className="tabular-nums text-foreground">{formatCurrencyEur(m.purchaseInvestment)}</dd>
            </div>
            <div className="flex justify-between gap-2" data-testid="kpi-stat-modifications">
              <dt>{t('metrics.modificationInvestment')}</dt>
              <dd className="tabular-nums text-foreground">{formatCurrencyEur(m.modificationInvestment)}</dd>
            </div>
            <div className="flex justify-between gap-2" data-testid="kpi-stat-inventory">
              <dt>
                <Link to="/inventory" className="underline-offset-4 hover:underline">
                  {t('metrics.inventoryStockValue')}
                </Link>
              </dt>
              <dd className="tabular-nums text-foreground">{formatCurrencyEur(m.inventoryStockValue)}</dd>
            </div>
          </dl>
        </KpiCard>

        <KpiCard
          icon={TrendingUp}
          label={t('kpi.revaluation')}
          value={`${increment > 0 ? '+' : ''}${formatPercentEs(increment)}`}
          testId="kpi-extra-avg-increment"
        >
          {topName && top?.price_increment != null ? (
            <span>
              {t('kpi.topRevaluation', {
                name: topName,
                value: `${Number(top.price_increment) > 0 ? '+' : ''}${formatPercentEs(top.price_increment)}`,
              })}
            </span>
          ) : (
            t('kpi.revaluationHint')
          )}
        </KpiCard>

        <KpiCard
          icon={Trophy}
          label={t('kpi.competitions')}
          value={t('kpi.activeCount', { count: Number(m.activeCompetitions) || 0 })}
          to="/competitions"
          linkLabel={t('kpi.openCompetitions')}
          testId="kpi-stat-competitions"
        >
          <span className={cn(!m.activeCompetitions && 'italic')}>
            {m.activeCompetitions ? t('kpi.competitionsHint') : t('kpi.noCompetitions')}
          </span>
        </KpiCard>
      </div>
    </section>
  );
};

export default DashboardKpiCards;
