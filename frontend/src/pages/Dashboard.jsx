import React, { Suspense, lazy, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Car,
  Clock,
  Gauge,
  LayoutDashboard,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Sparkles,
  Trophy,
} from 'lucide-react';
import ActivationSessionNudge from '../components/ActivationSessionNudge';
import DashboardTodayCard from '../components/dashboard/DashboardTodayCard';
import DashboardActivityCard from '../components/dashboard/DashboardActivityCard';
import DashboardKpiCards from '../components/dashboard/DashboardKpiCards';
import DashboardSkeleton from '../components/dashboard/DashboardSkeleton';
import { useDashboardData } from '../hooks/useDashboardData';
import { useAuth } from '../context/AuthContext';
import { Button } from '../components/ui/button';
import { Card, CardContent } from '../components/ui/card';
import { Alert, AlertDescription } from '../components/ui/alert';
import { Skeleton } from '../components/ui/skeleton';
import { Tabs, TabsContent } from '../components/ui/tabs';
import { ResponsiveTabsNav } from '../components/ui/responsive-tabs-nav';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../components/ui/dropdown-menu';
import { cn } from '../lib/utils';
import { getIntlLocale } from '../utils/formatUtils';
import { getActivationNudgeVariant, isActivationNudgeDismissed } from '../utils/activationNudge';

const BrandDistributionChart = lazy(() => import('../components/charts/BrandDistributionChart'));
const StoreDistributionChart = lazy(() => import('../components/charts/StoreDistributionChart'));
const VehiclesByTypeChart = lazy(() => import('../components/charts/VehiclesByTypeChart'));
const PerformanceByTypeChart = lazy(() => import('../components/charts/PerformanceByTypeChart'));
const InvestmentTimelineChart = lazy(() => import('../components/charts/InvestmentTimelineChart'));
const TopCostTable = lazy(() => import('../components/tables/TopCostTable'));
const TopComponentsTable = lazy(() => import('../components/tables/TopComponentsTable'));
const LaneComparisonChart = lazy(() => import('../components/LaneComparisonChart'));

const ChartFallback = () => (
  <Card className="shadow-sm">
    <CardContent className="space-y-3 p-6">
      <Skeleton className="h-5 w-40" />
      <Skeleton className="h-[220px] w-full" />
    </CardContent>
  </Card>
);

function DashboardPageHeader({
  displayName,
  todayLabel,
  contextLine,
  hint,
  primaryCta,
  secondaryCtas = [],
  menuItems = [],
  onRefresh,
  isRefreshing = false,
  t,
}) {
  const PrimaryIcon = primaryCta.icon;
  return (
    <header
      className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between"
      data-testid="dashboard-header"
    >
      <div className="min-w-0 space-y-1">
        <p className="text-sm text-muted-foreground">{todayLabel}</p>
        <h1 className="text-2xl font-semibold tracking-tight">
          {displayName ? t('welcomeNamed', { name: displayName }) : t('welcome')}
        </h1>
        {contextLine ? <p className="text-sm text-muted-foreground">{contextLine}</p> : null}
        {hint ? <p className="max-w-xl text-sm text-muted-foreground">{hint}</p> : null}
      </div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('quickActionsAria')}>
        <Button asChild>
          <Link to={primaryCta.to} data-testid="dashboard-primary-cta">
            {PrimaryIcon ? <PrimaryIcon className="mr-2 size-4" aria-hidden /> : null}
            {primaryCta.label}
          </Link>
        </Button>
        {secondaryCtas.map((cta) => {
          const SecondaryIcon = cta.icon;
          return (
            <Button key={cta.to} variant="outline" asChild>
              <Link to={cta.to} data-testid={cta.testId}>
                {SecondaryIcon ? <SecondaryIcon className="mr-2 size-4" aria-hidden /> : null}
                {cta.label}
              </Link>
            </Button>
          );
        })}
        {onRefresh ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onRefresh}
            disabled={isRefreshing}
            aria-label={t('refresh')}
            data-testid="dashboard-refresh"
          >
            <RefreshCw className={cn('size-4', isRefreshing && 'animate-spin')} aria-hidden />
          </Button>
        ) : null}
        {menuItems.length > 0 ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" data-testid="dashboard-more-actions" aria-label={t('moreActionsAria')}>
                <MoreHorizontal className="size-4" aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              {menuItems.map((item) => {
                const ItemIcon = item.icon;
                return (
                  <DropdownMenuItem key={item.to} asChild>
                    <Link to={item.to} className="flex cursor-pointer items-center gap-2">
                      {ItemIcon ? <ItemIcon className="size-4" aria-hidden /> : null}
                      {item.label}
                    </Link>
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
    </header>
  );
}

const Dashboard = () => {
  const { t } = useTranslation('dashboard');
  const locale = getIntlLocale();
  const { user } = useAuth();
  const {
    metrics,
    chartsData,
    actionItems,
    actionItemsError,
    maintenanceSummary,
    maintenanceError,
    trainingGoals,
    loading,
    isRefreshing,
    error,
    refetch,
  } = useDashboardData();

  const [analyticsTab, setAnalyticsTab] = useState('coleccion');
  const [sessionNudgeDismissed, setSessionNudgeDismissed] = useState(false);

  const displayName = useMemo(() => {
    const meta = user?.user_metadata;
    if (meta?.full_name && String(meta.full_name).trim()) return String(meta.full_name).trim();
    if (meta?.name && String(meta.name).trim()) return String(meta.name).trim();
    if (user?.email) return user.email.split('@')[0];
    return null;
  }, [user]);

  const todayLabel = useMemo(() => {
    const label = new Intl.DateTimeFormat(locale, {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(new Date());
    return label.charAt(0).toLocaleUpperCase(locale) + label.slice(1);
  }, [locale]);

  const suppressFirstNudge = !user?.user_metadata?.onboarding_dismissed_at;
  const sessionNudgeVisible = useMemo(() => {
    if (sessionNudgeDismissed) return false;
    const variant = getActivationNudgeVariant({
      totalVehicles: metrics.totalVehicles,
      totalTimings: metrics.totalTimings,
      timingsLast30Days: metrics.timingsLast30Days,
      timingsLast14Days: metrics.timingsLast14Days,
      suppressFirst: suppressFirstNudge,
    });
    if (!variant) return false;
    return !isActivationNudgeDismissed(variant);
  }, [
    sessionNudgeDismissed,
    metrics.totalVehicles,
    metrics.totalTimings,
    metrics.timingsLast30Days,
    metrics.timingsLast14Days,
    suppressFirstNudge,
  ]);

  const analyticsTabOptions = useMemo(
    () => [
      {
        value: 'coleccion',
        label: t('collection'),
        trigger: (
          <>
            <LayoutDashboard className="size-3.5 opacity-70" aria-hidden />
            {t('collection')}
          </>
        ),
      },
      {
        value: 'pista',
        label: t('track'),
        trigger: (
          <>
            <Gauge className="size-3.5 opacity-70" aria-hidden />
            {t('track')}
          </>
        ),
      },
      {
        value: 'inversion',
        label: t('investment'),
        trigger: (
          <>
            <Sparkles className="size-3.5 opacity-70" aria-hidden />
            {t('investment')}
          </>
        ),
      },
    ],
    [t],
  );

  if (loading) {
    return <DashboardSkeleton />;
  }

  if (error) {
    return (
      <Alert variant="destructive">
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    );
  }

  const isEmpty = !metrics.totalVehicles;

  const contextParts = isEmpty
    ? []
    : [
        t('vehicleCount', { count: metrics.totalVehicles }),
        metrics.activeCompetitions ? t('activeCompetitions', { count: metrics.activeCompetitions }) : null,
        metrics.progress?.daysSinceLastSession != null
          ? Number(metrics.progress.daysSinceLastSession) === 0
            ? t('lastSessionTodayShort')
            : t('lastSessionShort', { count: Number(metrics.progress.daysSinceLastSession) })
          : null,
      ].filter(Boolean);

  const nowZone = (
    <section className="space-y-4" aria-label={t('nowTitle')} data-testid="dashboard-now-section">
      <ActivationSessionNudge
        totalVehicles={metrics.totalVehicles}
        totalTimings={metrics.totalTimings}
        timingsLast30Days={metrics.timingsLast30Days}
        timingsLast14Days={metrics.timingsLast14Days}
        suppressFirst={suppressFirstNudge}
        onDismiss={() => setSessionNudgeDismissed(true)}
      />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <DashboardTodayCard
          className="lg:col-span-2"
          actionItems={actionItems}
          maintenanceSummary={maintenanceSummary}
          actionItemsError={actionItemsError}
          maintenanceError={maintenanceError}
        />
        <DashboardActivityCard
          progress={metrics.progress}
          totalTimings={metrics.totalTimings}
          sessionNudgeVisible={sessionNudgeVisible}
          trainingGoals={trainingGoals}
          bestTimeVehicle={metrics.bestTimeVehicle}
        />
      </div>
    </section>
  );

  if (isEmpty) {
    return (
      <div className="space-y-6">
        <DashboardPageHeader
          displayName={displayName}
          todayLabel={todayLabel}
          hint={t('emptyHint')}
          primaryCta={{ to: '/vehicles/new', label: t('addFirstVehicle'), icon: Plus }}
          secondaryCtas={[
            { to: '/session', label: t('newSession'), icon: Clock, testId: 'dashboard-secondary-session-cta' },
          ]}
          menuItems={[{ to: '/competitions', label: t('competitions'), icon: Trophy }]}
          onRefresh={() => refetch()}
          isRefreshing={isRefreshing}
          t={t}
        />
        {nowZone}
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="space-y-6">
        <DashboardPageHeader
          displayName={displayName}
          todayLabel={todayLabel}
          contextLine={contextParts.join(' · ')}
          primaryCta={{ to: '/session', label: t('newSession'), icon: Clock }}
          secondaryCtas={[
            { to: '/vehicles/new', label: t('addVehicle'), icon: Plus, testId: 'dashboard-secondary-vehicle-cta' },
          ]}
          menuItems={[
            { to: '/competitions', label: t('competitions'), icon: Trophy },
            { to: '/vehicles', label: t('vehicles'), icon: Car },
            { to: '/timings', label: t('timings'), icon: Clock },
          ]}
          onRefresh={() => refetch()}
          isRefreshing={isRefreshing}
          t={t}
        />
        {nowZone}
      </div>

      <DashboardKpiCards metrics={metrics} />

      <section className="space-y-3" aria-labelledby="dash-analytics-heading" data-testid="dashboard-analytics">
        <h2 id="dash-analytics-heading" className="text-lg font-semibold tracking-tight">
          {t('analyticsTitle')}
        </h2>

        <Tabs value={analyticsTab} onValueChange={setAnalyticsTab} className="w-full">
          <ResponsiveTabsNav
            value={analyticsTab}
            onValueChange={setAnalyticsTab}
            options={analyticsTabOptions}
            listClassName="sm:grid-cols-3 sm:max-w-md"
            triggerClassName="gap-1.5"
            listAriaLabel={t('tabsAria')}
            mobileLabel={t('tabsSectionLabel')}
          />

          <TabsContent value="coleccion" className="mt-4 focus-visible:outline-none">
            <Suspense fallback={<ChartFallback />}>
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <BrandDistributionChart data={chartsData.brandDistribution || []} />
                <VehiclesByTypeChart data={chartsData.vehiclesByType || []} />
              </div>
            </Suspense>
          </TabsContent>

          <TabsContent value="pista" className="mt-4 space-y-6 focus-visible:outline-none">
            <Suspense fallback={<ChartFallback />}>
              <PerformanceByTypeChart data={metrics.performanceByType || {}} />
            </Suspense>
            <Suspense fallback={<ChartFallback />}>
              <LaneComparisonChart />
            </Suspense>
          </TabsContent>

          <TabsContent value="inversion" className="mt-4 space-y-6 focus-visible:outline-none">
            <Suspense fallback={<ChartFallback />}>
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <InvestmentTimelineChart data={metrics.investmentHistory || []} />
                <StoreDistributionChart data={chartsData.storeDistribution || []} />
              </div>
            </Suspense>
            <Suspense fallback={<ChartFallback />}>
              <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
                <TopCostTable data={chartsData.topCostVehicles || []} />
              </div>
            </Suspense>
            <Suspense fallback={<ChartFallback />}>
              <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
                <TopComponentsTable data={chartsData.topComponents || []} />
              </div>
            </Suspense>
          </TabsContent>
        </Tabs>
      </section>
    </div>
  );
};

export default Dashboard;
