import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Plus } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card';
import { findNextPendingSlot } from './timingUtils';

/**
 * Rejilla ronda × piloto: verde = tiempo, NP = no participa, hueco = pendiente.
 * Pulsar una celda registra (o edita) ese tiempo.
 */
export default function RoundGrid({ data, canEdit, onRegister, onEdit }) {
  const { t } = useTranslation('competitions');
  const { competition, participants, timings, isClosed } = data;
  const rounds = Array.from({ length: competition?.rounds || 0 }, (_, i) => i + 1);
  const ordered = useMemo(
    () =>
      [...participants].sort(
        (a, b) => (a.start_order ?? Number.MAX_SAFE_INTEGER) - (b.start_order ?? Number.MAX_SAFE_INTEGER),
      ),
    [participants],
  );
  const bySlot = useMemo(() => {
    const map = {};
    timings.forEach((tm) => {
      map[`${tm.round_number}:${tm.participant_id}`] = tm;
    });
    return map;
  }, [timings]);
  const next = useMemo(
    () => findNextPendingSlot(participants, timings, competition?.rounds || 0),
    [participants, timings, competition?.rounds],
  );
  const interactive = canEdit && !isClosed;

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{t('race.gridTitle')}</CardTitle>
        <CardDescription>{interactive ? t('race.gridHint') : t('race.gridLegend')}</CardDescription>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <div
          className="grid min-w-full items-center gap-1 text-xs"
          style={{ gridTemplateColumns: `minmax(7rem, 1fr) repeat(${rounds.length}, 2.75rem)` }}
          role="table"
          aria-label={t('race.gridTitle')}
        >
          <span role="columnheader" />
          {rounds.map((r) => (
            <span key={r} role="columnheader" className="text-center text-muted-foreground">
              {t('race.roundShort', { n: r })}
            </span>
          ))}
          {ordered.map((p) => (
            <React.Fragment key={p.id}>
              <span role="rowheader" className="truncate pr-1 text-sm">{p.driver_name}</span>
              {rounds.map((r) => {
                const tm = bySlot[`${r}:${p.id}`];
                const isNext = next && next.participant_id === p.id && next.round_number === r;
                const label = tm
                  ? tm.did_not_participate
                    ? t('race.cellNp', { name: p.driver_name, round: r })
                    : t('race.cellDone', { name: p.driver_name, round: r, time: tm.total_time })
                  : t('race.cellPending', { name: p.driver_name, round: r });
                const cls = tm
                  ? tm.did_not_participate
                    ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
                    : 'bg-green-600/15 text-green-700 dark:text-green-400'
                  : isNext
                    ? 'border-2 border-primary'
                    : 'border border-dashed';
                const content = tm ? (
                  tm.did_not_participate ? t('timingsPage.np') : <Check className="size-3.5" />
                ) : isNext && interactive ? (
                  <Plus className="size-3.5" />
                ) : null;
                const onClick = !interactive
                  ? undefined
                  : tm
                    ? () => onEdit(tm)
                    : () => onRegister({ participant_id: p.id, round_number: r });
                return interactive ? (
                  <button
                    key={r}
                    type="button"
                    role="cell"
                    title={label}
                    aria-label={label}
                    onClick={onClick}
                    className={`grid h-9 place-items-center rounded transition-colors hover:bg-accent ${cls}`}
                  >
                    {content}
                  </button>
                ) : (
                  <span key={r} role="cell" title={label} aria-label={label} className={`grid h-9 place-items-center rounded ${cls}`}>
                    {content}
                  </span>
                );
              })}
            </React.Fragment>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
