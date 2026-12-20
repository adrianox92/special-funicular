import React from 'react';
import { useTranslation } from 'react-i18next';
import { Timer, TrendingDown, Car, CalendarDays } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader } from '../ui/card';
import { formatShortDate } from './timingsShared';

function Kpi({ icon: Icon, label, value, hint }) {
  return (
    <Card className="shadow-sm">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 p-4 pb-1">
        <CardDescription className="text-xs font-medium uppercase tracking-wide">{label}</CardDescription>
        <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </CardHeader>
      <CardContent className="p-4 pt-0">
        <div className="text-xl font-semibold tabular-nums sm:text-2xl">{value}</div>
        <p className="mt-0.5 truncate text-xs text-muted-foreground" title={typeof hint === 'string' ? hint : undefined}>
          {hint}
        </p>
      </CardContent>
    </Card>
  );
}

export default function TimingsKpiCards({ kpis }) {
  const { t } = useTranslation('timings');
  if (!kpis) return null;

  let deltaHint = t('list.kpi.sessionsDeltaSame');
  if (kpis.sessionsDelta > 0) deltaHint = t('list.kpi.sessionsDeltaUp', { count: kpis.sessionsDelta });
  if (kpis.sessionsDelta < 0) deltaHint = t('list.kpi.sessionsDeltaDown', { count: kpis.sessionsDelta });

  const rec = kpis.lastRecord;
  const recordHint = rec
    ? t('list.kpi.recordsHint', {
        vehicle: [rec.vehicle_manufacturer, rec.vehicle_model].filter(Boolean).join(' '),
        date: formatShortDate(rec.timing_date),
      })
    : t('list.kpi.recordsNone');

  const days = kpis.lastSessionDaysAgo;
  let lastValue = '—';
  if (days != null) {
    if (days <= 0) lastValue = t('list.kpi.today');
    else if (days === 1) lastValue = t('list.kpi.yesterday');
    else lastValue = t('list.kpi.daysAgo', { count: days });
  }
  const lastHint = kpis.lastSession
    ? t('list.kpi.lastSessionHint', { date: formatShortDate(kpis.lastSession.timing_date), count: kpis.lastDaySessions })
    : '';

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Kpi icon={Timer} label={t('list.kpi.sessions30')} value={kpis.sessions30} hint={deltaHint} />
      <Kpi icon={TrendingDown} label={t('list.kpi.records30')} value={kpis.records30} hint={recordHint} />
      <Kpi
        icon={Car}
        label={t('list.kpi.vehicles30')}
        value={kpis.vehicles30}
        hint={t('list.kpi.vehiclesHint', { total: kpis.vehiclesTotal })}
      />
      <Kpi icon={CalendarDays} label={t('list.kpi.lastSession')} value={lastValue} hint={lastHint} />
    </div>
  );
}
