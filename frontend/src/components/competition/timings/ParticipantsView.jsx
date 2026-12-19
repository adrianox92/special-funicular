import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Card, CardContent } from '../../ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table';
import { NpBadge } from './TimingCells';

/** Tiempos de cada piloto, en el mismo orden que la clasificación. */
export default function ParticipantsView({ data }) {
  const { t } = useTranslation('competitions');
  const { competition, participants, aggregatedTimes, timingsByParticipant, getVehicleInfo } = data;
  const totalRounds = competition?.rounds || 0;

  const ordered = useMemo(() => {
    const seen = new Set();
    const list = [];
    aggregatedTimes.forEach((row) => {
      const p = participants.find((x) => String(x.id) === String(row.participant_id));
      if (p && !seen.has(p.id)) {
        seen.add(p.id);
        list.push(p);
      }
    });
    participants.forEach((p) => {
      if (!seen.has(p.id)) list.push(p);
    });
    return list;
  }, [participants, aggregatedTimes]);

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {ordered.map((participant) => {
        const list = timingsByParticipant[participant.id] || [];
        const pct = totalRounds > 0 ? (list.length / totalRounds) * 100 : 0;
        return (
          <Card key={participant.id}>
            <CardContent className="pt-6">
              <h3 className="font-semibold">{participant.driver_name}</h3>
              <p className="text-muted-foreground text-sm mb-3">{getVehicleInfo(participant.id)}</p>
              <div className="flex items-center gap-3 mb-3">
                <div className="flex-1 h-2 rounded-full bg-muted overflow-hidden">
                  <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} />
                </div>
                <small className="text-muted-foreground">
                  {list.length}/{totalRounds}
                </small>
              </div>
              {list.length > 0 ? (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t('timingsPage.cols.round')}</TableHead>
                        <TableHead>{t('timingsPage.cols.best')}</TableHead>
                        <TableHead>{t('timingsPage.cols.total')}</TableHead>
                        <TableHead>{t('timingsPage.cols.average')}</TableHead>
                        <TableHead>{t('timingsPage.cols.laps')}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {list.map((timing) => (
                        <TableRow key={timing.id}>
                          <TableCell>{timing.round_number}</TableCell>
                          {timing.did_not_participate ? (
                            <TableCell colSpan={4}>
                              <NpBadge long />
                            </TableCell>
                          ) : (
                            <>
                              <TableCell className="tabular-nums">{timing.best_lap_time || '-'}</TableCell>
                              <TableCell className="tabular-nums">{timing.total_time || '-'}</TableCell>
                              <TableCell className="tabular-nums">{timing.average_time || '-'}</TableCell>
                              <TableCell>{timing.laps}</TableCell>
                            </>
                          )}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ) : (
                <p className="text-muted-foreground text-sm">{t('timingsPage.noTimingsDriver')}</p>
              )}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
