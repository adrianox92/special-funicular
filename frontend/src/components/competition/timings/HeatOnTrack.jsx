import React from 'react';
import { useTranslation } from 'react-i18next';
import { Ban, Check, Timer } from 'lucide-react';
import { Button } from '../../ui/button';
import { laneInRound } from '../../../utils/startGrid';
import LaneLabel from '../grid/LaneLabel';

/** Manga en pista: cada piloto con su carril en esta ronda y su botón para registrar el tiempo. */
export default function HeatOnTrack({ data, slot, canEdit, onRegister, onMarkNp }) {
  const { t } = useTranslation('competitions');
  const { participants, timings, competition } = data;
  const round = slot.round_number;
  const current = participants.find((p) => p.id === slot.participant_id).start_heat;
  const heatCount = Math.max(...participants.map((p) => p.start_heat));
  const pilotsIn = (heat, r) =>
    participants.filter((p) => p.start_heat === heat).sort((a, b) => laneInRound(a, r) - laneInRound(b, r));

  const nextHeat = current < heatCount ? current + 1 : 1;
  const nextRound = current < heatCount ? round : round + 1;

  return (
    <>
      <div className="rounded-md border">
        <p className="border-b bg-muted px-3 py-2 text-sm font-medium">
          {t('grid.onTrack', { heat: current, total: heatCount })}
        </p>
        <ul className="divide-y">
          {pilotsIn(current, round).map((p) => {
            const timing = timings.find((tm) => tm.participant_id === p.id && tm.round_number === round);
            return (
              <li key={p.id} className="flex min-h-14 items-center gap-3 px-3 py-1">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{p.driver_name}</span>
                  <LaneLabel lane={laneInRound(p, round)} className="text-muted-foreground" />
                </span>
                {timing ? (
                  <span className="flex items-center gap-1 text-sm tabular-nums text-muted-foreground">
                    {timing.did_not_participate ? t('timingsPage.np') : <><Check className="size-4" />{timing.total_time}</>}
                  </span>
                ) : canEdit ? (
                  <span className="flex shrink-0 gap-1">
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-10"
                      aria-label={t('race.registerFor', { name: p.driver_name })}
                      onClick={() => onRegister({ participant_id: p.id, round_number: round })}
                    >
                      <Timer className="size-4" />
                      {t('refereePanel.time')}
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-10 text-destructive hover:text-destructive"
                      aria-label={`${t('timingsPage.markNpAria')}: ${p.driver_name}`}
                      onClick={() => onMarkNp(p.id, round)}
                    >
                      <Ban className="size-4" />
                    </Button>
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      </div>
      {nextRound <= competition.rounds && (nextHeat !== current || nextRound !== round) && (
        <div className="rounded-md bg-muted p-3">
          <p className="text-xs text-muted-foreground">{t('grid.nextHeat', { heat: nextHeat, round: nextRound })}</p>
          <p className="text-sm">
            {pilotsIn(nextHeat, nextRound).map((p) => `${p.driver_name} (${t('grid.lane', { n: laneInRound(p, nextRound) })})`).join(', ')}
          </p>
        </div>
      )}
    </>
  );
}
