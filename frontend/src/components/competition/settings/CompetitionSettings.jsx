import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { History, Lock, LockOpen, Save } from 'lucide-react';
import { toast } from 'sonner';
import axios from '../../../lib/axios';
import { Alert, AlertDescription, AlertTitle } from '../../ui/alert';
import { Button } from '../../ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card';
import { Label } from '../../ui/label';
import { Textarea } from '../../ui/textarea';
import ConfirmDialog from '../ConfirmDialog';
import {
  CircuitField,
  DeadlineField,
  EventFields,
  FormatFields,
  HeatFormatFields,
  NameField,
  competitionToForm,
  formToPayload,
  validateCompetitionForm,
} from './CompetitionFormFields';
import useCircuitOptions from './useCircuitOptions';

const REASON_MIN = 10;

/** Campos que han cambiado respecto a la competición guardada. */
function diffPayload(next, current) {
  const out = {};
  Object.entries(next).forEach(([k, v]) => {
    const cur = current[k] ?? null;
    if (k === 'lane_rotation') {
      if (Boolean(v) !== Boolean(cur)) out[k] = v;
      return;
    }
    if (k === 'start_time') {
      if ((v || null) !== (cur ? String(cur).slice(0, 5) : null)) out[k] = v;
      return;
    }
    if (k === 'event_date') {
      if ((v || null) !== (cur ? String(cur).slice(0, 10) : null)) out[k] = v;
      return;
    }
    if (k === 'registration_deadline') {
      const a = v ? new Date(v).getTime() : null;
      const b = cur ? new Date(cur).getTime() : null;
      if (a !== b) out[k] = v;
      return;
    }
    if ((v ?? null) !== cur) out[k] = v;
  });
  return out;
}

/**
 * Sección "Ajustes": editable en borrador y publicada. Una vez iniciada o cerrada queda bloqueada,
 * salvo desbloqueo por fuerza mayor con un motivo que se guarda.
 */
export default function CompetitionSettings({ competition, onSaved }) {
  const { t, i18n } = useTranslation('competitions');
  const [form, setForm] = useState(() => competitionToForm(competition));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [unlockOpen, setUnlockOpen] = useState(false);
  const [reasonDraft, setReasonDraft] = useState('');
  const [unlockReason, setUnlockReason] = useState(null);
  const [history, setHistory] = useState([]);
  const circuitOptions = useCircuitOptions(competition?.club_id);

  const status = competition?.status || 'published';
  const locked = status === 'running' || status === 'closed';
  const editable = !locked || Boolean(unlockReason);

  useEffect(() => {
    setForm(competitionToForm(competition));
  }, [competition]);

  useEffect(() => {
    if (!competition?.id) return undefined;
    let cancelled = false;
    axios
      .get(`/competitions/${competition.id}/settings-unlocks`)
      .then((res) => !cancelled && setHistory(Array.isArray(res.data) ? res.data : []))
      .catch(() => !cancelled && setHistory([]));
    return () => {
      cancelled = true;
    };
  }, [competition]);

  const changes = useMemo(
    () => diffPayload(formToPayload(form, { includeEmptyEvent: true }), competition || {}),
    [form, competition],
  );
  const hasChanges = Object.keys(changes).length > 0;

  const patch = (p) => setForm((f) => ({ ...f, ...p }));

  const save = async () => {
    const errKey = validateCompetitionForm(form);
    if (errKey) {
      setError(t(errKey));
      return;
    }
    try {
      setSaving(true);
      setError(null);
      const body = { ...changes };
      if (unlockReason) body.force_unlock_reason = unlockReason;
      await axios.put(`/competitions/${competition.id}`, body);
      toast.success(t('settings.saved'));
      setUnlockReason(null);
      onSaved?.();
    } catch (err) {
      setError(err.response?.data?.error || t('settings.saveError'));
    } finally {
      setSaving(false);
    }
  };

  const confirmUnlock = () => {
    const r = reasonDraft.trim();
    if (r.length < REASON_MIN) return;
    setUnlockReason(r);
    setUnlockOpen(false);
  };

  const formatDateTime = (iso) =>
    new Date(iso).toLocaleString(i18n.language, { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      {locked && !unlockReason && (
        <Alert>
          <Lock className="size-4" />
          <AlertTitle>{t('settings.lockedTitle')}</AlertTitle>
          <AlertDescription>
            {status === 'closed' ? t('settings.lockedClosed') : t('settings.lockedRunning')}
          </AlertDescription>
        </Alert>
      )}
      {unlockReason && (
        <Alert variant="destructive">
          <LockOpen className="size-4" />
          <AlertTitle>{t('settings.unlockedTitle')}</AlertTitle>
          <AlertDescription>{t('settings.unlockedText', { reason: unlockReason })}</AlertDescription>
        </Alert>
      )}
      {!locked && (
        <p className="text-sm text-muted-foreground">{t('settings.editableHint')}</p>
      )}
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardContent className="space-y-4 pt-6">
          <NameField form={form} onChange={patch} disabled={!editable} />
          <EventFields form={form} onChange={patch} disabled={!editable} hasClub={Boolean(competition?.club_id)} />
          <FormatFields form={form} onChange={patch} disabled={!editable} />
          <HeatFormatFields
            form={form}
            onChange={patch}
            disabled={!editable}
            circuitLanes={circuitOptions.find((c) => c.id === form.circuit_id)?.num_lanes}
          />
          <CircuitField form={form} onChange={patch} circuitOptions={circuitOptions} disabled={!editable} />
          <DeadlineField form={form} onChange={patch} disabled={!editable} />
        </CardContent>
      </Card>

      {editable && (
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          {unlockReason && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setUnlockReason(null);
                setForm(competitionToForm(competition));
              }}
            >
              {t('settings.cancelUnlock')}
            </Button>
          )}
          <Button type="button" onClick={save} disabled={saving || !hasChanges}>
            <Save className="size-4" />
            {saving ? t('settings.saving') : t('settings.save')}
          </Button>
        </div>
      )}

      {locked && !unlockReason && (
        <Card className="border-destructive/40">
          <CardContent className="space-y-2 pt-6">
            <p className="text-sm font-medium">{t('settings.forceTitle')}</p>
            <p className="text-sm text-muted-foreground">{t('settings.forceText')}</p>
            <Button
              type="button"
              variant="outline"
              className="w-full border-destructive/50 text-destructive hover:text-destructive"
              onClick={() => {
                setReasonDraft('');
                setUnlockOpen(true);
              }}
            >
              <LockOpen className="size-4" />
              {t('settings.unlock')}
            </Button>
          </CardContent>
        </Card>
      )}

      {history.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <History className="size-4" />
              {t('settings.historyTitle')}
            </CardTitle>
            <CardDescription>{t('settings.historyText')}</CardDescription>
          </CardHeader>
          <CardContent className="divide-y">
            {history.map((h) => (
              <div key={h.id} className="py-2">
                <p className="text-sm">{h.reason}</p>
                <p className="text-xs text-muted-foreground">{formatDateTime(h.created_at)}</p>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <ConfirmDialog
        open={unlockOpen}
        onOpenChange={setUnlockOpen}
        title={t('settings.unlockDialog.title')}
        description={t('settings.unlockDialog.description', { count: competition?.timings_count || 0 })}
        confirmLabel={t('settings.unlockDialog.confirm')}
        destructive
        confirmDisabled={reasonDraft.trim().length < REASON_MIN}
        onConfirm={confirmUnlock}
      >
        <div className="space-y-2">
          <Label htmlFor="unlock-reason">{t('settings.unlockDialog.reason')}</Label>
          <Textarea
            id="unlock-reason"
            rows={3}
            value={reasonDraft}
            onChange={(e) => setReasonDraft(e.target.value)}
            placeholder={t('settings.unlockDialog.placeholder')}
            maxLength={500}
          />
          <p className="text-xs text-muted-foreground">{t('settings.unlockDialog.hint', { min: REASON_MIN })}</p>
        </div>
      </ConfirmDialog>
    </div>
  );
}
