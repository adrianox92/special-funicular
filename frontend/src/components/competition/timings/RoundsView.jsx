import React from 'react';
import { useTranslation } from 'react-i18next';
import { Ban, Clock, Trophy } from 'lucide-react';
import { Button } from '../../ui/button';
import { Badge } from '../../ui/badge';
import { Card, CardContent } from '../../ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table';
import { formatTimeDiff } from '../../../utils/formatTimeDiff';
import { adjustedRaceTimeSeconds, sortRoundTimings, timeStringToSeconds } from './timingUtils';
import { AdjustedTime, NpBadge, TimingRowActions } from './TimingCells';

function RoundStatusBadge({ count, total }) {
  const { t } = useTranslation('competitions');
  if (count === 0) return <Badge variant="secondary">{t('timingsPage.roundStatus.pending')}</Badge>;
  if (count >= total) {
    return <Badge className="bg-green-600 hover:bg-green-600">{t('timingsPage.roundStatus.completed')}</Badge>;
  }
  return <Badge className="bg-amber-500 hover:bg-amber-500">{t('timingsPage.roundStatus.partial')}</Badge>;
}

/**
 * Tiempos agrupados por ronda, con pendientes y acciones rápidas (registrar / NP).
 */
export default function RoundsView({ data, canEdit, onRegister, onMarkNp, onEdit, onPenalty, onDelete }) {
  const { t } = useTranslation('competitions');
  const { competition, participants, timingsByRound, getParticipantName, getAvailableParticipantsForRound, isComplete } =
    data;
  const rounds = Array.from({ length: competition?.rounds || 0 }, (_, i) => i + 1);

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {rounds.map((roundNumber) => {
        const roundTimings = timingsByRound[roundNumber] || [];
        const { sorted, participating, bestLap } = sortRoundTimings(roundTimings);
        const leader = participating[0];
        const leaderTime = leader ? adjustedRaceTimeSeconds(leader) ?? 0 : 0;
        const pending = canEdit && !isComplete ? getAvailableParticipantsForRound(String(roundNumber)) : [];

        return (
          <Card key={roundNumber}>
            <CardContent className="pt-6">
              <div className="flex justify-between items-center mb-3">
                <h3 className="font-semibold">{t('timingsPage.roundTitle', { n: roundNumber })}</h3>
                <RoundStatusBadge count={roundTimings.length} total={participants.length} />
              </div>

              {sorted.length > 0 ? (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="text-center w-[52px]">{t('timingsPage.cols.pos')}</TableHead>
                        <TableHead>{t('timingsPage.cols.driver')}</TableHead>
                        <TableHead className="text-center">{t('timingsPage.cols.total')}</TableHead>
                        <TableHead className="text-center">{t('timingsPage.cols.diff')}</TableHead>
                        <TableHead className="text-center">{t('timingsPage.cols.bestLap')}</TableHead>
                        <TableHead className="text-center">{t('timingsPage.cols.lapsShort')}</TableHead>
                        {canEdit && <TableHead className="text-center">{t('timingsPage.cols.actions')}</TableHead>}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {sorted.map((timing, index) => {
                        const isDnp = Boolean(timing.did_not_participate);
                        const isBestLap = !isDnp && bestLap && timing.id === bestLap.id;
                        const current = isDnp ? 0 : adjustedRaceTimeSeconds(timing) ?? 0;
                        const timeDiff =
                          isDnp || !leader || timing.id === leader.id ? '-' : formatTimeDiff(current - leaderTime);
                        const penalty = Number(timing.penalty_seconds) || 0;
                        const adjusted = timeStringToSeconds(timing.total_time) + penalty;
                        return (
                          <TableRow key={timing.id}>
                            <TableCell className="text-center p-1 text-sm">
                              {isDnp ? (
                                <NpBadge />
                              ) : (
                                <Badge
                                  variant={index === 0 ? 'default' : 'secondary'}
                                  className={index === 0 ? 'bg-green-600 hover:bg-green-600' : ''}
                                >
                                  {index + 1}
                                </Badge>
                              )}
                            </TableCell>
                            <TableCell className="p-1 text-sm break-words">
                              {getParticipantName(timing.participant_id)}
                            </TableCell>
                            <TableCell className="font-bold text-center p-1 text-sm tabular-nums">
                              {isDnp ? (
                                <span className="text-muted-foreground">—</span>
                              ) : (
                                <AdjustedTime baseLabel={timing.total_time} adjustedSeconds={adjusted} penalty={penalty} />
                              )}
                            </TableCell>
                            <TableCell className="text-center p-1 text-sm text-muted-foreground tabular-nums">
                              {timeDiff}
                            </TableCell>
                            <TableCell
                              className={`text-center p-1 text-sm tabular-nums ${
                                isBestLap ? 'font-bold text-amber-600 bg-amber-500/10' : ''
                              }`}
                            >
                              {isDnp ? (
                                <span className="text-muted-foreground">—</span>
                              ) : (
                                <>
                                  {timing.best_lap_time || '-'}
                                  {isBestLap && <Trophy className="inline ml-1 size-3 align-middle" aria-hidden />}
                                </>
                              )}
                            </TableCell>
                            <TableCell className="text-center p-1 text-sm">
                              {isDnp ? <span className="text-muted-foreground">—</span> : timing.laps}
                            </TableCell>
                            {canEdit && (
                              <TableCell className="text-center p-1">
                                <TimingRowActions
                                  timing={timing}
                                  disabled={data.isClosed}
                                  onEdit={onEdit}
                                  onPenalty={onPenalty}
                                  onDelete={onDelete}
                                />
                              </TableCell>
                            )}
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              ) : (
                <p className="text-muted-foreground text-sm">{t('timingsPage.noTimings')}</p>
              )}

              {pending.length > 0 && (
                <div className="mt-4 border-t pt-3">
                  <p className="text-xs font-medium text-muted-foreground mb-2">{t('timingsPage.pendingInRound')}</p>
                  <div className="flex flex-wrap gap-2">
                    {pending.map((p) => (
                      <div
                        key={p.id}
                        className="inline-flex items-center gap-1 rounded-md border bg-muted/40 pl-2 pr-1 py-1 text-xs"
                      >
                        <span className="font-medium mr-1">{p.driver_name}</span>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2"
                          aria-label={t('timingsPage.registerFor', { name: p.driver_name, n: roundNumber })}
                          onClick={() => onRegister({ participant_id: p.id, round_number: roundNumber })}
                          disabled={data.isClosed}
                        >
                          <Clock className="size-3" />
                          {t('timingsPage.registerShort')}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2 text-destructive"
                          aria-label={t('timingsPage.markNpAria')}
                          title={t('timingsPage.markNpHint')}
                          onClick={() => onMarkNp(p.id, roundNumber)}
                          disabled={data.isClosed}
                        >
                          <Ban className="size-3" />
                          {t('timingsPage.np')}
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
