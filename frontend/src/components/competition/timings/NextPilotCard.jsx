import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Ban, Timer } from 'lucide-react';
import { Button } from '../../ui/button';
import { Card, CardContent } from '../../ui/card';
import { findNextPendingSlot } from './timingUtils';

/**
 * Progreso de la carrera y "siguiente en pista": la ronda más baja con huecos y, dentro de ella,
 * el primer piloto por orden de salida que aún no tiene tiempo.
 */
export default function NextPilotCard({ data, canEdit, onRegister, onMarkNp }) {
  const { t } = useTranslation('competitions');
  const { competition, participants, timings, getParticipantName, getVehicleInfo, isClosed } = data;
  const rounds = competition?.rounds || 0;
  const total = participants.length * rounds;
  const done = Math.min(timings.length, total);
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  const next = useMemo(() => findNextPendingSlot(participants, timings, rounds), [participants, timings, rounds]);
  const currentRound = next?.round_number ?? rounds;

  return (
    <Card>
      <CardContent className="space-y-3 pt-6">
        <div className="flex items-center justify-between text-sm">
          <span className="font-medium">{t('race.roundOf', { round: currentRound, total: rounds })}</span>
          <span className="tabular-nums text-muted-foreground">{t('race.timesCount', { done, total })}</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} />
        </div>
        {next ? (
          <>
            <div className="rounded-md bg-muted/50 p-3">
              <p className="text-xs text-muted-foreground">{t('race.nextOnTrack')}</p>
              <p className="font-semibold">
                {getParticipantName(next.participant_id)}
                <span className="font-normal text-muted-foreground"> · {getVehicleInfo(next.participant_id)}</span>
              </p>
              <p className="text-xs text-muted-foreground">{t('timingsPage.roundTitle', { n: next.round_number })}</p>
            </div>
            {canEdit && !isClosed && (
              <div className="flex gap-2">
                <Button
                  className="h-11 flex-1"
                  onClick={() => onRegister({ participant_id: next.participant_id, round_number: next.round_number })}
                >
                  <Timer className="size-4" />
                  {t('race.registerFor', { name: getParticipantName(next.participant_id) })}
                </Button>
                <Button
                  variant="outline"
                  className="h-11 text-destructive hover:text-destructive"
                  onClick={() => onMarkNp(next.participant_id, next.round_number)}
                  aria-label={t('timingsPage.markNpAria')}
                >
                  <Ban className="size-4" />
                  {t('timingsPage.np')}
                </Button>
              </div>
            )}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">{t('race.allDone')}</p>
        )}
      </CardContent>
    </Card>
  );
}
