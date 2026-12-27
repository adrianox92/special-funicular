import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import axios from '../../../lib/axios';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { Switch } from '../../ui/switch';
import { Alert, AlertDescription } from '../../ui/alert';
import { TimeInput, TimeInputHint } from '../../ui/TimeInput';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../../ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select';
import { laneInRound } from '../../../utils/startGrid';
import { averageTimeFromTotalAndLaps } from './timingUtils';

const EMPTY_FORM = {
  participant_id: '',
  round_number: '',
  best_lap_time: '',
  total_time: '',
  laps: '',
  average_time: '',
  lane: '',
  circuit_id: '',
  did_not_participate: false,
};

function formFromTiming(timing) {
  const isDnp = Boolean(timing.did_not_participate);
  return {
    participant_id: String(timing.participant_id),
    round_number: String(timing.round_number),
    circuit_id: timing.circuit_id || '',
    best_lap_time: isDnp ? '' : timing.best_lap_time,
    total_time: isDnp ? '' : timing.total_time,
    laps: isDnp ? '' : timing.laps,
    average_time: isDnp ? '' : timing.average_time,
    lane: timing.lane || '',
    did_not_participate: isDnp,
  };
}

/**
 * Alta / edición de un tiempo de competición.
 * @param {{ timing?: object, preset?: { participant_id, round_number } }} target
 */
export default function TimingFormDialog({ open, onOpenChange, target, data, onSaved }) {
  const { t } = useTranslation('competitions');
  const { competition, participants, participantsMap, circuits, getVehicleInfo, getAvailableParticipantsForRound, isComplete } =
    data;
  const editingTiming = target?.timing || null;
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  /** Carril que le toca en la parrilla ('' si no hay). */
  const plannedLane = (participantId, round) => String(laneInRound(participantsMap[participantId], round) ?? '');

  useEffect(() => {
    if (!open) return;
    if (editingTiming) setForm(formFromTiming(editingTiming));
    else if (target?.preset?.participant_id && target?.preset?.round_number) {
      setForm({
        ...EMPTY_FORM,
        participant_id: String(target.preset.participant_id),
        round_number: String(target.preset.round_number),
        lane: plannedLane(target.preset.participant_id, target.preset.round_number),
      });
    } else setForm(EMPTY_FORM);
    // Solo al abrir: una recarga de datos en segundo plano no debe borrar lo escrito.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editingTiming, target]);

  useEffect(() => {
    if (form.did_not_participate) return;
    const avg = averageTimeFromTotalAndLaps(form.total_time, form.laps);
    setForm((prev) => ((prev.average_time || '') === (avg || '') ? prev : { ...prev, average_time: avg }));
  }, [form.total_time, form.laps, form.did_not_participate]);

  const set = (patch) => setForm((prev) => ({ ...prev, ...patch }));

  const available = form.round_number ? getAvailableParticipantsForRound(form.round_number) : participants;
  let selectable = available;
  if (editingTiming) {
    const current = participantsMap[editingTiming.participant_id];
    if (current && !available.some((p) => p.id === current.id)) selectable = [current, ...available];
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!editingTiming && form.round_number && available.length === 0) {
      toast.warning(t('timingsPage.form.noneAvailable'));
      return;
    }
    let payload;
    if (form.did_not_participate) {
      payload = { participant_id: form.participant_id, round_number: form.round_number, did_not_participate: true };
    } else {
      const average_time = averageTimeFromTotalAndLaps(form.total_time, form.laps);
      if (!average_time) {
        toast.error(t('timingsPage.form.invalidTotal'));
        return;
      }
      payload = { ...form, average_time, did_not_participate: false };
    }
    try {
      setSaving(true);
      if (editingTiming) {
        await axios.put(`/competitions/${competition.id}/timings/${editingTiming.id}`, payload);
      } else {
        await axios.post(`/competitions/${competition.id}/timings`, payload);
      }
      toast.success(t('timingsPage.form.saved'));
      onOpenChange(false);
      onSaved?.();
    } catch (err) {
      console.error('Error al guardar tiempo:', err);
      toast.error(err.response?.data?.error || t('timingsPage.form.saveError'));
    } finally {
      setSaving(false);
    }
  };

  const submitLabel = form.did_not_participate
    ? editingTiming
      ? t('timingsPage.form.saveNp')
      : t('timingsPage.form.registerNp')
    : editingTiming
      ? t('timingsPage.form.saveTiming')
      : t('timingsPage.form.registerTiming');

  const dnp = form.did_not_participate;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editingTiming ? t('timingsPage.form.editTitle') : t('timingsPage.form.newTitle')}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit}>
          <div className="space-y-4 py-2">
            {!editingTiming && !(form.round_number && form.participant_id) && (
              <Alert>
                <AlertDescription>{t('timingsPage.form.tip')}</AlertDescription>
              </Alert>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="round_number">{t('timingsPage.form.round')} *</Label>
                <Select
                  value={form.round_number ? String(form.round_number) : undefined}
                  onValueChange={(value) => set({ round_number: value, participant_id: '' })}
                  disabled={Boolean(editingTiming)}
                >
                  <SelectTrigger id="round_number">
                    <SelectValue placeholder={t('timingsPage.form.selectRound')} />
                  </SelectTrigger>
                  <SelectContent>
                    {Array.from({ length: competition?.rounds || 0 }, (_, i) => i + 1).map((round) => (
                      <SelectItem key={round} value={String(round)}>
                        {t('timingsPage.roundTitle', { n: round })}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="participant_id">{t('timingsPage.form.participant')} *</Label>
                <Select
                  value={form.participant_id ? String(form.participant_id) : undefined}
                  onValueChange={(value) => set({ participant_id: value, lane: plannedLane(value, form.round_number) })}
                  disabled={!form.round_number || Boolean(editingTiming)}
                >
                  <SelectTrigger id="participant_id">
                    <SelectValue
                      placeholder={
                        !form.round_number
                          ? t('timingsPage.form.selectRoundFirst')
                          : t('timingsPage.form.selectParticipant')
                      }
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {selectable.map((p) => (
                      <SelectItem key={p.id} value={String(p.id)}>
                        {p.driver_name} - {getVehicleInfo(p.id)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {!editingTiming && form.round_number && available.length === 0 && (
                  <p className="text-sm text-amber-600">{t('timingsPage.form.allHaveTime')}</p>
                )}
              </div>

              <div className="sm:col-span-2 flex items-center justify-between gap-3 rounded-md border bg-muted/40 p-3">
                <div>
                  <Label htmlFor="did_not_participate" className="font-medium">
                    {t('timingsPage.form.dnpLabel')}
                  </Label>
                  <p className="text-xs text-muted-foreground mt-1">{t('timingsPage.form.dnpHint')}</p>
                </div>
                <Switch
                  id="did_not_participate"
                  checked={dnp}
                  onCheckedChange={(checked) =>
                    set({
                      did_not_participate: checked,
                      ...(checked && {
                        best_lap_time: '',
                        total_time: '',
                        laps: '',
                        average_time: '',
                        lane: '',
                        circuit_id: '',
                      }),
                    })
                  }
                />
              </div>

              {!dnp ? <TimeInputHint className="sm:col-span-2" /> : null}

              <div className="space-y-2">
                <Label htmlFor="best_lap_time">
                  {t('timingsPage.form.bestLap')} {!dnp && '*'}
                </Label>
                <TimeInput
                  id="best_lap_time"
                  value={form.best_lap_time}
                  onChange={(val) => set({ best_lap_time: val })}
                  required={!dnp}
                  disabled={dnp}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="total_time">
                  {t('timingsPage.form.totalTime')} {!dnp && '*'}
                </Label>
                <TimeInput
                  id="total_time"
                  value={form.total_time}
                  onChange={(val) => set({ total_time: val })}
                  required={!dnp}
                  disabled={dnp}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="laps">
                  {t('timingsPage.form.laps')} {!dnp && '*'}
                </Label>
                <Input
                  id="laps"
                  type="number"
                  inputMode="numeric"
                  value={form.laps}
                  onChange={(e) => set({ laps: e.target.value })}
                  required={!dnp}
                  disabled={dnp}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="average_time">{t('timingsPage.form.average')}</Label>
                <Input
                  id="average_time"
                  readOnly
                  value={form.average_time}
                  placeholder="00:00.000"
                  className="bg-muted"
                  disabled={dnp}
                />
                <p className="text-xs text-muted-foreground">{t('timingsPage.form.averageHint')}</p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="lane">{t('timingsPage.form.lane')}</Label>
                <Input
                  id="lane"
                  inputMode="numeric"
                  value={form.lane}
                  onChange={(e) => set({ lane: e.target.value })}
                  disabled={dnp}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="circuit_id">{t('timingsPage.form.circuit')}</Label>
                <Select
                  value={form.circuit_id || 'none'}
                  onValueChange={(v) => set({ circuit_id: v === 'none' ? '' : v })}
                  disabled={dnp}
                >
                  <SelectTrigger id="circuit_id">
                    <SelectValue placeholder={t('timingsPage.form.circuitPlaceholder')} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">{t('timingsPage.form.none')}</SelectItem>
                    {circuits.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t('timingsPage.cancel')}
            </Button>
            <Button
              type="submit"
              disabled={saving || !form.round_number || !form.participant_id || (!editingTiming && isComplete)}
            >
              {submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
