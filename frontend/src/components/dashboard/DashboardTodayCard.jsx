import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { CalendarClock, Car, CheckCircle2, ChevronRight, Package, Trophy, Wrench } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Progress } from '../ui/progress';
import { cn } from '../../lib/utils';
import { buildTodayItems } from '../../utils/dashboardToday';
import { competitionDetailPath } from '../../utils/competitionRoutes';
import { formatMaintenanceKind, getIntlLocale } from '../../utils/formatUtils';

const KIND_ICON = {
  competition: Trophy,
  maintenanceDue: CalendarClock,
  lowStock: Package,
  staleCircuit: Car,
  maintenanceStale: Wrench,
};

function formatShortDate(raw) {
  if (!raw) return null;
  const d = new Date(String(raw).slice(0, 10));
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(getIntlLocale(), { day: 'numeric', month: 'short' });
}

function describeItem(item, t) {
  switch (item.kind) {
    case 'competition':
      return {
        title: item.name,
        meta: item.total
          ? t('today.competitionMeta', { remaining: item.remaining, total: item.total, pct: item.progress })
          : t('today.competitionMetaShort', { count: item.remaining }),
        to: competitionDetailPath(item.id, { section: 'race' }),
        cta: t('today.registerTimings'),
        primary: true,
        progress: item.progress,
      };
    case 'maintenanceDue':
      return {
        title: item.vehicleName || t('vehicleFallback', { id: item.vehicleId }),
        meta: [formatMaintenanceKind(item.maintenanceKind), formatShortDate(item.dueAt)].filter(Boolean).join(' · '),
        to: `/vehicles/${item.vehicleId}?tab=maintenance`,
        cta: t('today.open'),
        warn: true,
      };
    case 'lowStock':
      return item.count > 1
        ? {
            title: t('today.lowStockGroup', { count: item.count }),
            meta: item.names.join(', '),
            to: '/inventory',
            cta: t('today.inventory'),
            warn: true,
          }
        : {
            title: item.name,
            meta: t('today.lowStockMeta', { quantity: item.quantity, min: item.minStock }),
            to: '/inventory',
            cta: t('today.inventory'),
            warn: true,
          };
    case 'staleCircuit':
      return {
        title: t('today.staleCircuit', { count: item.count, circuit: item.circuitName }),
        meta: item.vehicles
          .map((v) => t('today.vehicleDaysAgo', { name: v.name, days: v.daysSince }))
          .join(' · '),
        to: '/session',
        cta: t('newSession'),
      };
    case 'maintenanceStale':
      return {
        title: t('today.maintenanceStale', { count: item.count }),
        meta:
          item.count > item.names.length
            ? t('today.namesAndMore', { names: item.names.join(', '), count: item.count - item.names.length })
            : item.names.join(', '),
        to: '/vehicles',
        cta: t('garage'),
      };
    default:
      return null;
  }
}

const DashboardTodayCard = ({ actionItems, maintenanceSummary, actionItemsError, maintenanceError, className }) => {
  const { t } = useTranslation('dashboard');
  const { items, hiddenCount } = useMemo(
    () => buildTodayItems(actionItems, maintenanceSummary),
    [actionItems, maintenanceSummary],
  );
  const loadFailed = Boolean(actionItemsError || maintenanceError);

  return (
    <Card className={cn('min-w-0 shadow-sm', className)} data-testid="dashboard-today">
      <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
        <div className="min-w-0 space-y-1">
          <CardTitle id="dash-today-heading" className="text-base">
            {t('today.title')}
          </CardTitle>
          <CardDescription>{t('today.desc')}</CardDescription>
        </div>
        {items.length ? (
          <Badge variant="secondary" className="shrink-0" data-testid="dashboard-today-count">
            {t('today.count', { count: items.length + hiddenCount })}
          </Badge>
        ) : null}
      </CardHeader>
      <CardContent className="p-0">
        {items.length ? (
          <ul className="divide-y border-t" aria-labelledby="dash-today-heading">
            {items.map((item) => {
              const d = describeItem(item, t);
              if (!d) return null;
              const Icon = KIND_ICON[item.kind];
              return (
                <li
                  key={item.key}
                  className="flex items-center gap-3 px-4 py-3 sm:px-6"
                  data-testid="dashboard-today-item"
                  data-kind={item.kind}
                >
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted" aria-hidden>
                    <Icon className="size-4 text-muted-foreground" />
                  </div>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex min-w-0 items-center gap-2">
                      <p className="truncate text-sm font-medium">{d.title}</p>
                      <Badge variant="outline" className="hidden shrink-0 text-[10px] font-normal sm:inline-flex">
                        {t(`today.kind.${item.kind}`)}
                      </Badge>
                    </div>
                    {d.meta ? (
                      <p
                        className={cn(
                          'truncate text-xs',
                          d.warn ? 'text-amber-700 dark:text-amber-300' : 'text-muted-foreground',
                        )}
                      >
                        {d.meta}
                      </p>
                    ) : null}
                    {d.progress != null ? (
                      <Progress value={d.progress} className="mt-1 h-1.5 max-w-xs" aria-label={d.meta} />
                    ) : null}
                  </div>
                  <Button
                    asChild
                    size="sm"
                    variant={d.primary ? 'default' : 'ghost'}
                    className="shrink-0 px-2 sm:px-3"
                  >
                    <Link to={d.to} aria-label={`${d.cta}: ${d.title}`}>
                      <span className="hidden sm:inline">{d.cta}</span>
                      <ChevronRight className="size-4 sm:ml-1" aria-hidden />
                    </Link>
                  </Button>
                </li>
              );
            })}
          </ul>
        ) : (
          <div
            className="flex items-center gap-2 border-t px-4 py-4 text-sm text-muted-foreground sm:px-6"
            data-testid="dashboard-today-empty"
          >
            <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" aria-hidden />
            {loadFailed ? t('today.partialEmpty') : t('today.allClear')}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2.5 text-xs text-muted-foreground sm:px-6">
          <span>
            {loadFailed
              ? t('today.loadError')
              : hiddenCount > 0
                ? t('today.hiddenMore', { count: hiddenCount })
                : t('today.thresholdHint', { days: actionItems?.staleDaysThreshold ?? 60 })}
          </span>
          <Link to="/settings" className="underline-offset-4 hover:text-foreground hover:underline">
            {t('today.adjustAlerts')}
          </Link>
        </div>
      </CardContent>
    </Card>
  );
};

export default DashboardTodayCard;
