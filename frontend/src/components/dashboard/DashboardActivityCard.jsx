import React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Activity, Clock, Flame, Target, Timer } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Button } from '../ui/button';
import { Progress } from '../ui/progress';
import { Separator } from '../ui/separator';
import { cn } from '../../lib/utils';
import { emptyProgress, sessionsMonthDelta, shouldShowProgressCta } from '../../utils/myProgress';
import { formatLapTimeDisplay, getIntlLocale } from '../../utils/formatUtils';

const UNKNOWN_CIRCUIT = 'No especificado';

function lastSessionCopy(daysSinceLastSession, t) {
  if (daysSinceLastSession == null) return t('myProgress.lastSessionNever');
  if (Number(daysSinceLastSession) === 0) return t('myProgress.lastSessionToday');
  return t('myProgress.lastSessionDays', { count: Number(daysSinceLastSession) });
}

function monthName(offset = 0) {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() + offset);
  return new Intl.DateTimeFormat(getIntlLocale(), { month: 'long' }).format(d);
}

const StatTile = ({ value, label, testId, valueClassName, icon: Icon }) => (
  <div className="min-w-0 rounded-md border px-2 py-2.5 text-center">
    <p
      className={cn('flex items-center justify-center gap-1 text-xl font-bold tabular-nums', valueClassName)}
      data-testid={testId}
    >
      {Icon ? <Icon className="size-4 text-orange-500" aria-hidden /> : null}
      {value}
    </p>
    <p className="mt-0.5 text-[11px] leading-tight text-muted-foreground">{label}</p>
  </div>
);

const DashboardActivityCard = ({
  progress,
  totalTimings = 0,
  sessionNudgeVisible = false,
  trainingGoals = [],
  bestTimeVehicle = null,
  className,
}) => {
  const { t } = useTranslation('dashboard');
  const data = { ...emptyProgress(), ...(progress || {}) };
  const sessionsThisMonth = Number(data.sessionsThisMonth) || 0;
  const delta = sessionsMonthDelta(sessionsThisMonth, data.sessionsLastMonth);
  const weekStreak = Number(data.consecutiveWeeksWithSession) || 0;
  const neverTimed = (Number(totalTimings) || 0) < 1 && sessionsThisMonth < 1;
  const showCta = shouldShowProgressCta({
    sessionsThisMonth,
    daysSinceLastSession: data.daysSinceLastSession,
    totalTimings,
    sessionNudgeVisible,
  });
  const goals = (trainingGoals || []).slice(0, 2);
  const bestCircuit =
    bestTimeVehicle?.circuit && bestTimeVehicle.circuit !== UNKNOWN_CIRCUIT ? bestTimeVehicle.circuit : null;

  return (
    <Card className={cn('min-w-0 shadow-sm', className)} data-testid="my-progress-card" aria-labelledby="dash-activity">
      <CardHeader>
        <CardTitle id="dash-activity" className="flex items-center gap-2 text-base">
          <Activity className="size-4" aria-hidden />
          {t('activity.title')}
        </CardTitle>
        <CardDescription>{lastSessionCopy(data.daysSinceLastSession, t)}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {neverTimed ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">{t('myProgress.zeroBody')}</p>
            {showCta ? (
              <Button asChild size="sm" data-testid="my-progress-cta">
                <Link to="/session">
                  <Clock className="mr-2 size-4" aria-hidden />
                  {t('myProgress.cta')}
                </Link>
              </Button>
            ) : null}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2">
              <StatTile
                value={sessionsThisMonth}
                label={t('activity.sessionsIn', { month: monthName(0) })}
                testId="my-progress-sessions"
              />
              <StatTile
                value={
                  delta > 0
                    ? t('myProgress.deltaUp', { count: delta })
                    : delta < 0
                      ? t('myProgress.deltaDown', { count: Math.abs(delta) })
                      : t('myProgress.deltaSame')
                }
                label={t('activity.vsMonth', { month: monthName(-1) })}
                testId="my-progress-delta"
                valueClassName={
                  delta > 0 ? 'text-emerald-600 dark:text-emerald-400' : delta < 0 ? 'text-muted-foreground' : undefined
                }
              />
              <StatTile
                value={weekStreak}
                label={t('activity.weekStreak', { count: weekStreak })}
                testId="my-progress-streak"
                icon={weekStreak >= 2 ? Flame : null}
              />
            </div>
            {showCta ? (
              <Button asChild size="sm" variant="outline" className="w-full" data-testid="my-progress-cta">
                <Link to="/session">
                  <Clock className="mr-2 size-4" aria-hidden />
                  {t('myProgress.cta')}
                </Link>
              </Button>
            ) : null}
          </>
        )}

        {goals.length ? (
          <>
            <Separator />
            <div className="space-y-3" data-testid="dashboard-training-goals">
              <p className="flex items-center gap-2 text-sm font-medium">
                <Target className="size-4" aria-hidden />
                {t('trainingGoals.title')}
              </p>
              {goals.map((g) => (
                <div key={g.id} className="space-y-1.5">
                  <div className="flex justify-between gap-2 text-xs">
                    <span className="truncate text-muted-foreground">
                      {[g.vehicle?.manufacturer, g.vehicle?.model].filter(Boolean).join(' ')} · {g.circuit_name}
                      {g.lane ? ` · ${t('trainingGoals.lane', { lane: g.lane })}` : ''}
                    </span>
                    <span className="shrink-0 tabular-nums">{g.progress_pct}%</span>
                  </div>
                  <Progress value={g.progress_pct} aria-label={t('trainingGoals.title')} />
                  <p className="font-mono text-xs text-muted-foreground">
                    {g.goal_type === 'lap_time'
                      ? t('trainingGoals.lapProgress', { current: g.current_display, target: g.target_display })
                      : t('trainingGoals.consistencyProgress', {
                          current: g.current_value != null ? Number(g.current_value).toFixed(1) : '—',
                          target: g.target_display,
                        })}
                  </p>
                </div>
              ))}
            </div>
          </>
        ) : null}

        {bestTimeVehicle?.best_lap_time ? (
          <>
            <Separator />
            <div className="flex items-center justify-between gap-3" data-testid="dashboard-best-lap">
              <div className="min-w-0">
                <p className="flex items-center gap-2 text-sm font-medium">
                  <Timer className="size-4" aria-hidden />
                  {bestCircuit ? t('activity.bestLapAt', { circuit: bestCircuit }) : t('activity.bestLap')}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {[bestTimeVehicle.manufacturer, bestTimeVehicle.model].filter(Boolean).join(' ')}
                </p>
              </div>
              <p className="shrink-0 font-mono text-lg font-semibold tabular-nums">
                {formatLapTimeDisplay(bestTimeVehicle.best_lap_time)}
              </p>
            </div>
          </>
        ) : null}
      </CardContent>
    </Card>
  );
};

export default DashboardActivityCard;
