import React, { useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Flag,
  Smartphone,
  Ban,
  Clock,
} from 'lucide-react';
import { Button } from './ui/button';
import { Card, CardContent } from './ui/card';
import { Badge } from './ui/badge';
import { Input } from './ui/input';
import { TimeInput, TimeInputHint } from './ui/TimeInput';
import { Label } from './ui/label';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import { averageTimeFromTotalAndLaps } from './competition/timings/timingUtils';
import LaneLabel from './competition/grid/LaneLabel';
import { compareOnTrack, laneInRound } from '../utils/startGrid';


/**
 * @param {object} props
 * @param {object|null} props.competition
 * @param {Array} props.participants
 * @param {Array} props.timings
 * @param {number} props.round
 * @param {(n: number) => void} props.setRound
 * @param {() => Promise<void>} props.onReload
 * @param {(method: string, path: string, body?: object) => Promise<import('axios').AxiosResponse>} props.apiRequest
 * @param {() => void} [props.onBack]
 * @param {boolean} [props.showBackButton]
 */
export default function CompetitionRefereePanel({
  competition,
  participants,
  timings,
  round,
  setRound,
  onReload,
  apiRequest,
  onBack,
  showBackButton = true,
}) {
  const { t } = useTranslation('competitions');
  const { t: tc } = useTranslation('common');
  const [timingModal, setTimingModal] = useState({ open: false, timing: null, participant: null });
  const [form, setForm] = useState({
    best_lap_time: '',
    total_time: '',
    laps: '',
    lane: '',
  });
  const [penaltyModal, setPenaltyModal] = useState({ open: false, timing: null });
  const [penaltyValue, setPenaltyValue] = useState('0');
  const [penaltyLoading, setPenaltyLoading] = useState(false);
  const [savingTiming, setSavingTiming] = useState(false);

  const timingsByRound = React.useMemo(() => {
    const map = {};
    (timings || []).forEach((tm) => {
      if (!map[tm.round_number]) map[tm.round_number] = [];
      map[tm.round_number].push(tm);
    });
    return map;
  }, [timings]);

  const openTimingModal = (participant, existingTiming) => {
    if (existingTiming && !existingTiming.did_not_participate) {
      setForm({
        best_lap_time: existingTiming.best_lap_time || '',
        total_time: existingTiming.total_time || '',
        laps: existingTiming.laps != null ? String(existingTiming.laps) : '',
        lane: existingTiming.lane || '',
      });
    } else {
      setForm({
        best_lap_time: '',
        total_time: '',
        laps: '',
        lane: String(laneInRound(participant, round) ?? ''),
      });
    }
    setTimingModal({ open: true, timing: existingTiming || null, participant });
  };

  const closeTimingModal = () => {
    setTimingModal({ open: false, timing: null, participant: null });
    setForm({
      best_lap_time: '',
      total_time: '',
      laps: '',
      lane: '',
    });
  };

  const submitTiming = async (e) => {
    e.preventDefault();
    const { participant, timing } = timingModal;
    if (!participant) return;

    const average_time = averageTimeFromTotalAndLaps(form.total_time, form.laps);
    if (!average_time) {
      toast.error(t('refereePanel.toast.required'));
      return;
    }

    const payload = {
      participant_id: participant.id,
      round_number: round,
      best_lap_time: form.best_lap_time,
      total_time: form.total_time,
      laps: form.laps,
      average_time,
      lane: form.lane || '',
      did_not_participate: false,
    };
    if (competition?.circuit_id) {
      payload.circuit_id = String(competition.circuit_id);
    }

    setSavingTiming(true);
    try {
      if (timing?.id) {
        await apiRequest('put', `/timings/${timing.id}`, payload);
        toast.success(t('refereePanel.toast.updated'));
      } else {
        await apiRequest('post', '/timings', payload);
        toast.success(t('refereePanel.toast.created'));
      }
      closeTimingModal();
      await onReload();
    } catch (err) {
      toast.error(err.response?.data?.error || t('refereePanel.toast.saveError'));
    } finally {
      setSavingTiming(false);
    }
  };

  const handleMarkNP = async (participantId) => {
    try {
      await apiRequest('post', '/timings', {
        participant_id: participantId,
        round_number: round,
        did_not_participate: true,
      });
      toast.success(t('refereePanel.toast.npMarked'));
      await onReload();
    } catch (err) {
      toast.error(err.response?.data?.error || t('refereePanel.toast.npError'));
    }
  };

  const savePenalty = async () => {
    const pt = penaltyModal.timing;
    if (!pt) return;
    setPenaltyLoading(true);
    try {
      await apiRequest('patch', `/timings/${pt.id}/penalty`, {
        penalty_seconds: Number(penaltyValue) || 0,
      });
      setPenaltyModal({ open: false, timing: null });
      setPenaltyValue('0');
      await onReload();
      toast.success(t('refereePanel.toast.penaltySaved'));
    } catch {
      toast.error(t('refereePanel.toast.penaltyError'));
    } finally {
      setPenaltyLoading(false);
    }
  };

  const getTimingForParticipant = (participantId) => {
    const list = timingsByRound[round] || [];
    return list.find((x) => x.participant_id === participantId) || null;
  };

  const maxRound = competition?.rounds || 1;
  const roundCompleteCount = (timingsByRound[round] || []).length;

  return (
    <div className="mx-auto max-w-lg px-3 pb-10 pt-4 space-y-4">
      <div className="flex items-center gap-2">
        {showBackButton && onBack ? (
          <Button variant="outline" size="icon" onClick={onBack} aria-label={tc('actions.back')}>
            <ChevronLeft className="size-4" />
          </Button>
        ) : null}
        <div className="min-w-0 flex-1">
          <h1 className="text-lg font-bold leading-tight flex items-center gap-2">
            <Smartphone className="size-5 shrink-0" />
            {t('refereePanel.title')}
          </h1>
          <p className="text-sm text-muted-foreground truncate">{competition?.name}</p>
        </div>
      </div>

      <Card>
        <CardContent className="flex items-center justify-between gap-3 pt-6">
          <Button
            type="button"
            variant="outline"
            size="icon"
            disabled={round <= 1}
            onClick={() => setRound((r) => Math.max(1, r - 1))}
            aria-label={t('refereePanel.prevRound')}
          >
            <ChevronLeft className="size-4" />
          </Button>
          <div className="text-center">
            <p className="text-2xl font-bold tabular-nums">{t('refereePanel.round', { round })}</p>
            <p className="text-xs text-muted-foreground">
              {t('refereePanel.registered', { done: roundCompleteCount, total: participants.length })}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="icon"
            disabled={round >= maxRound}
            onClick={() => setRound((r) => Math.min(maxRound, r + 1))}
            aria-label={t('refereePanel.nextRound')}
          >
            <ChevronRight className="size-4" />
          </Button>
        </CardContent>
      </Card>

      <ul className="space-y-3">
        {[...participants].sort(compareOnTrack).map((p) => {
          const lane = laneInRound(p, round);
          const tm = getTimingForParticipant(p.id);
          const dnp = tm?.did_not_participate;
          const hasTime = tm && !dnp;
          return (
            <li key={p.id}>
              <Card className="overflow-hidden">
                <CardContent className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold leading-snug">{p.driver_name || t('refereePanel.driverFallback')}</p>
                      <p className="text-xs text-muted-foreground truncate">
                        {p.vehicles
                          ? `${p.vehicles.manufacturer} ${p.vehicles.model}`
                          : p.vehicle_model || '—'}
                      </p>
                      {lane ? (
                        <p className="mt-1 flex items-center gap-2 text-sm">
                          {t('grid.heat', { n: p.start_heat })}
                          <LaneLabel lane={lane} />
                        </p>
                      ) : null}
                    </div>
                    {dnp ? (
                      <Badge variant="secondary">{t('timingsPage.np')}</Badge>
                    ) : hasTime ? (
                      <Badge variant="default" className="shrink-0">
                        <Clock className="size-3 mr-1" />
                        OK
                      </Badge>
                    ) : (
                      <Badge variant="outline">{t('refereePanel.pending')}</Badge>
                    )}
                  </div>

                  {hasTime ? (
                    <div className="text-sm space-y-1 rounded-md bg-muted/40 p-2">
                      <p>
                        <span className="text-muted-foreground">{t('refereePanel.total')}</span>
                        {tm.total_time || '—'}
                      </p>
                      <p>
                        <span className="text-muted-foreground">{t('refereePanel.bestLapShort')}</span>
                        {tm.best_lap_time || '—'}
                      </p>
                      {Number(tm.penalty_seconds) > 0 ? (
                        <p className="text-amber-700 dark:text-amber-400">
                          {t('refereePanel.penalty', { seconds: tm.penalty_seconds })}
                        </p>
                      ) : null}
                    </div>
                  ) : null}

                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      className="flex-1 min-w-[100px]"
                      onClick={() => openTimingModal(p, tm)}
                    >
                      {hasTime || dnp ? t('refereePanel.changeTime') : t('refereePanel.time')}
                    </Button>
                    {!dnp && tm ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        className="gap-1"
                        onClick={() => {
                          setPenaltyModal({ open: true, timing: tm });
                          setPenaltyValue(String(tm.penalty_seconds ?? 0));
                        }}
                      >
                        <Flag className="size-3.5" />
                        {t('refereePanel.penaltyShort')}
                      </Button>
                    ) : null}
                    {!dnp ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="gap-1 text-destructive border-destructive/30"
                        onClick={() => handleMarkNP(p.id)}
                      >
                        <Ban className="size-3.5" />
                        {t('timingsPage.np')}
                      </Button>
                    ) : null}
                  </div>
                </CardContent>
              </Card>
            </li>
          );
        })}
      </ul>

      <Dialog open={timingModal.open} onOpenChange={(o) => !o && closeTimingModal()}>
        <DialogContent className="max-h-[min(90dvh,calc(100dvh-2rem))] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {t('refereePanel.dialogTitle', { round, driver: timingModal.participant?.driver_name || '' })}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={submitTiming} className="grid gap-4 py-2">
            <TimeInputHint />
            <div className="space-y-2">
              <Label htmlFor="ref-total">{t('refereePanel.totalTime')}</Label>
              <TimeInput
                id="ref-total"
                value={form.total_time}
                onChange={(val) => setForm((f) => ({ ...f, total_time: val }))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ref-laps">{t('refereePanel.laps')}</Label>
              <Input
                id="ref-laps"
                type="number"
                min={1}
                value={form.laps}
                onChange={(e) => setForm((f) => ({ ...f, laps: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ref-best">{t('refereePanel.bestLap')}</Label>
              <TimeInput
                id="ref-best"
                value={form.best_lap_time}
                onChange={(val) => setForm((f) => ({ ...f, best_lap_time: val }))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ref-lane">{t('refereePanel.lane')}</Label>
              <Input
                id="ref-lane"
                value={form.lane}
                onChange={(e) => setForm((f) => ({ ...f, lane: e.target.value }))}
              />
            </div>
            <DialogFooter className="flex-col gap-2 sm:flex-row">
              <Button type="button" variant="outline" onClick={closeTimingModal} disabled={savingTiming}>
                {tc('actions.cancel')}
              </Button>
              <Button type="submit" disabled={savingTiming}>
                {savingTiming ? t('refereePanel.saving') : tc('actions.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={penaltyModal.open} onOpenChange={(o) => !o && setPenaltyModal({ open: false, timing: null })}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('refereePanel.penaltyTitle')}</DialogTitle>
          </DialogHeader>
          <Input
            type="number"
            step="0.001"
            min={0}
            value={penaltyValue}
            onChange={(e) => setPenaltyValue(e.target.value)}
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setPenaltyModal({ open: false, timing: null })}>
              {tc('actions.cancel')}
            </Button>
            <Button type="button" onClick={savePenalty} disabled={penaltyLoading}>
              {penaltyLoading ? t('refereePanel.saving') : tc('actions.save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
