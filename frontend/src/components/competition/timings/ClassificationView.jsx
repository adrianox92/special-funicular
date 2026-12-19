import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Trophy } from 'lucide-react';
import { Badge } from '../../ui/badge';
import { Card, CardContent } from '../../ui/card';
import { Tabs, TabsList, TabsTrigger } from '../../ui/tabs';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table';
import { formatTimeDiff } from '../../../utils/formatTimeDiff';
import { isUsableBestLapTimeString, mapParticipantStatToAggregatedRow, secondsToTimeString } from './timingUtils';
import { AdjustedTime } from './TimingCells';

const PODIUM = {
  1: 'bg-green-600 hover:bg-green-600 text-white',
  2: 'bg-amber-500 hover:bg-amber-500 text-white',
  3: 'bg-blue-600 hover:bg-blue-600 text-white',
};

const racedOf = (row) => (row.rounds_completed || 0) - (row.rounds_dnp || 0);

/** Clasificación general o por categoría. */
export default function ClassificationView({ data }) {
  const { t } = useTranslation('competitions');
  const {
    competition,
    aggregatedTimes,
    categoryRankings,
    hasCategoryRules,
    pointsByParticipant,
    getParticipantName,
    getVehicleInfo,
  } = data;
  const [activeTab, setActiveTab] = useState('general');
  // Con menos rondas corridas el tiempo no es comparable: se muestra cuántas rondas faltan.
  const gapLabel = (row, ref) => {
    const missing = racedOf(ref) - racedOf(row);
    if (missing > 0) return t('timingsPage.classification.roundsBehind', { count: missing });
    return formatTimeDiff(row.total_time_seconds - ref.total_time_seconds);
  };

  const categoryRows = useMemo(() => {
    const map = {};
    categoryRankings.forEach((ranking) => {
      map[ranking.category_id] = (ranking.sortedParticipants || []).map((stat) =>
        mapParticipantStatToAggregatedRow(stat, competition?.rounds || 0),
      );
    });
    return map;
  }, [categoryRankings, competition?.rounds]);

  const isGeneral = activeTab === 'general' || !hasCategoryRules;
  const rows = isGeneral ? aggregatedTimes : categoryRows[activeTab] || [];
  const categoryName = categoryRankings.find((r) => r.category_id === activeTab)?.category_name;

  return (
    <Card>
      <CardContent className="pt-6">
        {hasCategoryRules && categoryRankings.length > 0 && (
          <Tabs value={activeTab} onValueChange={setActiveTab} className="mb-4">
            <TabsList className="flex h-auto min-h-9 w-full flex-wrap gap-1">
              <TabsTrigger value="general" className="text-xs sm:text-sm">
                {t('timingsPage.classification.general')}
              </TabsTrigger>
              {categoryRankings.map((ranking) => (
                <TabsTrigger key={ranking.category_id} value={ranking.category_id} className="text-xs sm:text-sm">
                  {ranking.category_name}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        )}
        <h3 className="font-semibold mb-3 flex items-center gap-2">
          <Trophy className="size-4" />
          {isGeneral
            ? t('timingsPage.classification.generalTitle')
            : t('timingsPage.classification.categoryTitle', { name: categoryName || '' })}
        </h3>
        {rows.length > 0 ? (
          <>
          {/* Móvil: lista compacta (posición, piloto, tiempo, puntos) */}
          <ol className="divide-y sm:hidden">
            {rows.map((row, index) => (
              <li key={row.id} className="flex items-center gap-3 py-2.5">
                <Badge variant="secondary" className={`size-7 shrink-0 justify-center rounded-full p-0 ${PODIUM[row.position] || ''}`}>
                  {row.position}
                </Badge>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{getParticipantName(row.participant_id)}</p>
                  <p className="truncate text-xs tabular-nums text-muted-foreground">
                    {secondsToTimeString(row.total_time_seconds)}
                    {index > 0 ? ` · ${gapLabel(row, rows[0])}` : ''}
                    {' · '}
                    {t('timingsPage.classification.roundsShort', {
                      done: row.rounds_completed - row.rounds_dnp,
                      total: competition?.rounds || 0,
                    })}
                    {row.penalty_seconds > 0 ? ` · +${row.penalty_seconds}s` : ''}
                  </p>
                </div>
                <Badge variant="outline" className="shrink-0 tabular-nums">
                  {t('manage.table.pointsShort', { count: pointsByParticipant[row.participant_id] ?? 0 })}
                </Badge>
              </li>
            ))}
          </ol>
          <div className="hidden overflow-x-auto sm:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('timingsPage.cols.pos')}</TableHead>
                  <TableHead>{t('timingsPage.cols.driver')}</TableHead>
                  <TableHead>{t('timingsPage.cols.vehicle')}</TableHead>
                  <TableHead>{t('timingsPage.cols.bestLap')}</TableHead>
                  <TableHead>{t('timingsPage.cols.totalTime')}</TableHead>
                  <TableHead>{t('timingsPage.cols.gapLeader')}</TableHead>
                  <TableHead>{t('timingsPage.cols.gapPrev')}</TableHead>
                  <TableHead>{t('timingsPage.cols.rounds')}</TableHead>
                  <TableHead>{t('timingsPage.cols.laps')}</TableHead>
                  <TableHead>{t('timingsPage.cols.points')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row, index) => {
                  const leaderDiff =
                    index === 0 ? '-' : gapLabel(row, rows[0]);
                  const previousDiff =
                    index === 0 ? '-' : gapLabel(row, rows[index - 1]);
                  return (
                    <TableRow key={row.id}>
                      <TableCell>
                        <Badge variant="secondary" className={PODIUM[row.position] || ''}>
                          {row.position}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-bold">{getParticipantName(row.participant_id)}</TableCell>
                      <TableCell className="text-muted-foreground">{getVehicleInfo(row.participant_id)}</TableCell>
                      <TableCell className="text-amber-600 font-bold tabular-nums">
                        {isUsableBestLapTimeString(row.best_lap_time) ? row.best_lap_time : '—'}
                      </TableCell>
                      <TableCell className="font-bold tabular-nums">
                        <AdjustedTime
                          baseLabel={secondsToTimeString(row.total_time_seconds - row.penalty_seconds)}
                          adjustedSeconds={row.total_time_seconds}
                          penalty={row.penalty_seconds}
                        />
                      </TableCell>
                      <TableCell className="tabular-nums">{leaderDiff}</TableCell>
                      <TableCell className="tabular-nums">{previousDiff}</TableCell>
                      <TableCell>
                        <Badge variant="secondary">
                          {row.rounds_completed - row.rounds_dnp}/{competition?.rounds || 0}
                        </Badge>
                      </TableCell>
                      <TableCell>{row.total_laps}</TableCell>
                      <TableCell>{pointsByParticipant[row.participant_id] ?? 0}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
          </>
        ) : (
          <p className="text-muted-foreground text-center py-8">{t('timingsPage.classification.empty')}</p>
        )}
      </CardContent>
    </Card>
  );
}
