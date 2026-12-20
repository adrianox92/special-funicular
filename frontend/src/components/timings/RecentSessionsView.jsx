import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { BarChart3 } from 'lucide-react';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Separator } from '../ui/separator';
import { Table, TableBody, TableCell, TableRow } from '../ui/table';
import { deduplicateMultiSourceSessions, SourceBadges } from '../SessionTimeline';
import { formatDate } from '../../utils/formatUtils';
import { circuitNameOf, formatLapTime, groupSessionsByDay, hasLapData } from '../../utils/timingsListModel';
import { formatSessionTime, SessionActionsMenu } from './timingsShared';

const DAYS_PAGE = 7;

function dayTitle(day) {
  const s = formatDate(`${day}T12:00:00`, { weekday: 'long', day: 'numeric', month: 'long' });
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : day;
}

/**
 * Sesiones agrupadas por día (sustituye a la «Timeline multi-fuente»): duplicados de sync
 * colapsados, origen y marca de récord personal.
 */
export default function RecentSessionsView({ sessions, personalBestIds, actions }) {
  const { t } = useTranslation('timings');
  const [visibleDays, setVisibleDays] = useState(DAYS_PAGE);
  const days = useMemo(() => groupSessionsByDay(deduplicateMultiSourceSessions(sessions)), [sessions]);

  if (days.length === 0) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-sm text-muted-foreground">{t('list.recentEmpty')}</CardContent>
      </Card>
    );
  }

  const isPb = (s) => (s._mergedIds?.length ? s._mergedIds : [s.id]).some((id) => personalBestIds.has(id));
  const vehicle = (s) => [s.vehicle_manufacturer, s.vehicle_model].filter(Boolean).join(' ');
  const place = (s, laneLabel) => [circuitNameOf(s), s.lane ? laneLabel(s.lane) : null].filter(Boolean).join(' · ');

  return (
    <div className="space-y-4">
      {days.slice(0, visibleDays).map(({ day, sessions: list }) => (
        <Card key={day} className="shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 p-4 pb-2 md:px-6">
            <CardTitle className="text-sm font-semibold">{dayTitle(day)}</CardTitle>
            <CardDescription className="text-xs">{t('list.sessions', { count: list.length })}</CardDescription>
          </CardHeader>

          <CardContent className="hidden pt-0 md:block">
            <Table>
              <TableBody>
                {list.map((s) => (
                  <TableRow key={`${s.id}-${s.timing_date}`}>
                    <TableCell className="w-16 py-2 tabular-nums text-muted-foreground">{formatSessionTime(s.timing_date) || '—'}</TableCell>
                    <TableCell className="py-2 font-medium">
                      <Link to={`/vehicles/${s.vehicle_id}`} className="text-primary hover:underline">
                        {vehicle(s)}
                      </Link>
                    </TableCell>
                    <TableCell className="py-2 text-muted-foreground">{place(s, (lane) => t('lane', { lane }))}</TableCell>
                    <TableCell className="py-2">
                      <SourceBadges sources={s._sources} />
                    </TableCell>
                    <TableCell className="py-2 text-right font-mono whitespace-nowrap">
                      {s.total_time ? formatLapTime(s.total_time) : '—'}
                      {s.laps ? <span className="ml-1 text-xs text-muted-foreground">({t('list.lapsShort', { count: s.laps })})</span> : null}
                    </TableCell>
                    <TableCell className="py-2 text-right whitespace-nowrap">
                      {isPb(s) && <Badge className="mr-2 text-[10px]">{t('list.personalBest')}</Badge>}
                      <span className="font-mono font-semibold">{formatLapTime(s.best_lap_time)}</span>
                    </TableCell>
                    <TableCell className="w-[150px] py-2 text-right whitespace-nowrap">
                      {hasLapData(s) && (
                        <Button type="button" variant="ghost" size="sm" className="h-8 px-2" onClick={() => actions.openAnalysis(s)}>
                          <BarChart3 className="mr-1 size-4" />
                          {t('list.actions.analysis')}
                        </Button>
                      )}
                      <SessionActionsMenu session={s} actions={actions} hideAnalysis />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>

          <CardContent className="p-0 md:hidden">
            {list.map((s, i) => (
              <React.Fragment key={`${s.id}-${s.timing_date}`}>
                {i > 0 && <Separator />}
                <div className="flex items-center gap-3 px-4 py-3">
                  <span className="w-10 shrink-0 text-xs tabular-nums text-muted-foreground">{formatSessionTime(s.timing_date) || ''}</span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{vehicle(s)}</div>
                    <div className="truncate text-xs text-muted-foreground">{place(s, (lane) => t('list.laneShort', { lane }))}</div>
                  </div>
                  <div className="text-right">
                    <div className="font-mono text-sm font-semibold">{formatLapTime(s.best_lap_time)}</div>
                    {isPb(s) && <Badge className="px-1.5 py-0 text-[10px]">{t('list.personalBestShort')}</Badge>}
                  </div>
                  <SessionActionsMenu session={s} actions={actions} />
                </div>
              </React.Fragment>
            ))}
          </CardContent>
        </Card>
      ))}
      {days.length > visibleDays && (
        <div className="flex justify-center">
          <Button type="button" variant="outline" onClick={() => setVisibleDays((n) => n + DAYS_PAGE)}>
            {t('list.moreDays')}
          </Button>
        </div>
      )}
    </div>
  );
}
