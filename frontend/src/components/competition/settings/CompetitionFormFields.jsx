import React from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { Switch } from '../../ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../ui/select';
import { competitionCircuitLabel } from '../../../utils/competitionCircuits';

/** ISO → valor de <input type="datetime-local"> en hora local. */
export function isoToLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function emptyCompetitionForm() {
  return {
    name: '',
    num_slots: '',
    rounds: '1',
    laps_per_round: '',
    circuit_id: '',
    club_id: '',
    registration_deadline: '',
    is_multi_stage: false,
    event_date: '',
    start_time: '',
    location: '',
  };
}

export function competitionToForm(c) {
  return {
    name: c?.name || '',
    num_slots: c?.num_slots != null ? String(c.num_slots) : '',
    rounds: c?.rounds != null ? String(c.rounds) : '1',
    laps_per_round: c?.laps_per_round != null ? String(c.laps_per_round) : '',
    circuit_id: c?.circuit_id || '',
    club_id: c?.club_id || '',
    registration_deadline: isoToLocalInput(c?.registration_deadline),
    is_multi_stage: Boolean(c?.is_multi_stage),
    event_date: c?.event_date ? String(c.event_date).slice(0, 10) : '',
    start_time: c?.start_time ? String(c.start_time).slice(0, 5) : '',
    location: c?.location || '',
  };
}

/** Las vueltas fijas solo aplican con una ronda y sin multi-tramo. */
export function lapsEnabled(form) {
  return !form.is_multi_stage && parseInt(form.rounds || '1', 10) <= 1;
}

/**
 * Cuerpo para POST/PUT /competitions a partir del formulario.
 * Fecha, hora y lugar solo se envían si tienen valor, salvo con includeEmptyEvent
 * (Ajustes, para poder borrarlos), así crear sigue funcionando sin la migración.
 */
export function formToPayload(form, { includeEmptyEvent = false } = {}) {
  const event = {
    event_date: form.event_date || null,
    start_time: form.event_date && form.start_time ? form.start_time : null,
    location: form.location?.trim() || null,
  };
  const eventPayload = includeEmptyEvent
    ? event
    : Object.fromEntries(Object.entries(event).filter(([, v]) => v != null));
  return {
    ...eventPayload,
    name: form.name.trim(),
    num_slots: parseInt(form.num_slots, 10),
    rounds: parseInt(form.rounds, 10),
    laps_per_round: lapsEnabled(form) && form.laps_per_round ? parseInt(form.laps_per_round, 10) : null,
    circuit_id: form.circuit_id || null,
    is_multi_stage: Boolean(form.is_multi_stage),
    registration_deadline: form.registration_deadline
      ? new Date(form.registration_deadline).toISOString()
      : null,
  };
}

/** Devuelve la clave i18n del primer error o null. */
export function validateCompetitionForm(form) {
  if (!form.name.trim()) return 'form.errors.name';
  const slots = parseInt(form.num_slots, 10);
  if (!Number.isFinite(slots) || slots < 1) return 'form.errors.slots';
  const rounds = parseInt(form.rounds, 10);
  if (!Number.isFinite(rounds) || rounds < 1) return 'form.errors.rounds';
  return null;
}

export function NameField({ form, onChange, disabled }) {
  const { t } = useTranslation('competitions');
  return (
    <div className="space-y-2">
      <Label htmlFor="cf-name">{t('form.name')}</Label>
      <Input
        id="cf-name"
        placeholder={t('form.namePlaceholder')}
        value={form.name}
        onChange={(e) => onChange({ name: e.target.value })}
        disabled={disabled}
        maxLength={200}
      />
    </div>
  );
}

export function FormatFields({ form, onChange, disabled }) {
  const { t } = useTranslation('competitions');
  const roundsNum = parseInt(form.rounds || '1', 10);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          <Label htmlFor="cf-slots">{t('form.slots')}</Label>
          <Input
            id="cf-slots"
            type="number"
            inputMode="numeric"
            min="1"
            max="200"
            placeholder="8"
            value={form.num_slots}
            onChange={(e) => onChange({ num_slots: e.target.value })}
            disabled={disabled}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="cf-rounds">{t('form.rounds')}</Label>
          <Input
            id="cf-rounds"
            type="number"
            inputMode="numeric"
            min="1"
            placeholder="3"
            value={form.rounds}
            onChange={(e) => {
              const next = e.target.value;
              const n = parseInt(next || '1', 10);
              onChange({ rounds: next, ...(n > 1 ? { laps_per_round: '' } : {}) });
            }}
            disabled={disabled}
          />
        </div>
      </div>
      <p className="-mt-2 text-xs text-muted-foreground">{t('form.slotsRoundsHint')}</p>

      <div className="space-y-2">
        <Label htmlFor="cf-laps">{t('form.laps')}</Label>
        <Input
          id="cf-laps"
          type="number"
          inputMode="numeric"
          min="1"
          placeholder={t('form.lapsPlaceholder')}
          value={form.laps_per_round}
          onChange={(e) => onChange({ laps_per_round: e.target.value })}
          disabled={disabled || !lapsEnabled(form)}
        />
        <p className="text-xs text-muted-foreground">
          {form.is_multi_stage
            ? t('form.lapsHintMultiStage')
            : roundsNum > 1
              ? t('form.lapsHintRounds')
              : t('form.lapsHint')}
        </p>
      </div>

      <div className="flex items-start justify-between gap-3 rounded-md border p-3">
        <div className="space-y-1">
          <Label htmlFor="cf-multistage">{t('form.multiStage')}</Label>
          <p className="text-xs text-muted-foreground">{t('form.multiStageHint')}</p>
        </div>
        <Switch
          id="cf-multistage"
          checked={form.is_multi_stage}
          onCheckedChange={(checked) =>
            onChange({ is_multi_stage: checked, ...(checked ? { laps_per_round: '' } : {}) })
          }
          disabled={disabled}
        />
      </div>
    </div>
  );
}

export function CircuitField({ form, onChange, circuitOptions, disabled }) {
  const { t } = useTranslation('competitions');
  return (
    <div className="space-y-2">
      <Label htmlFor="cf-circuit">
        {form.is_multi_stage ? t('form.circuitDefault') : t('form.circuit')}
      </Label>
      <Select
        value={form.circuit_id || 'none'}
        onValueChange={(v) => onChange({ circuit_id: v === 'none' ? '' : v })}
        disabled={disabled}
      >
        <SelectTrigger id="cf-circuit">
          <SelectValue placeholder={t('form.circuitPlaceholder')} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="none">{t('form.none')}</SelectItem>
          {circuitOptions.map((c) => (
            <SelectItem key={c.id} value={c.id}>
              {competitionCircuitLabel(c)}
              {c.num_lanes ? ` · ${t('form.lanes', { count: c.num_lanes })}` : ''}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <p className="text-xs text-muted-foreground">
        {form.is_multi_stage ? t('form.circuitHintMultiStage') : t('form.circuitHint')}
      </p>
    </div>
  );
}

export function EventFields({ form, onChange, disabled, hasClub }) {
  const { t } = useTranslation('competitions');
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-[1fr_auto] gap-3">
        <div className="space-y-2">
          <Label htmlFor="cf-event-date">{t('form.eventDate')}</Label>
          <Input
            id="cf-event-date"
            type="date"
            value={form.event_date}
            onChange={(e) =>
              onChange({ event_date: e.target.value, ...(e.target.value ? {} : { start_time: '' }) })
            }
            disabled={disabled}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="cf-start-time">{t('form.startTime')}</Label>
          <Input
            id="cf-start-time"
            type="time"
            className="w-28"
            value={form.start_time}
            onChange={(e) => onChange({ start_time: e.target.value })}
            disabled={disabled || !form.event_date}
          />
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="cf-location">{t('form.location')}</Label>
        <Input
          id="cf-location"
          placeholder={t('form.locationPlaceholder')}
          value={form.location}
          onChange={(e) => onChange({ location: e.target.value })}
          disabled={disabled}
          maxLength={500}
        />
        <p className="text-xs text-muted-foreground">
          {hasClub ? t('form.eventHintClub') : t('form.eventHint')}
        </p>
      </div>
    </div>
  );
}

export function DeadlineField({ form, onChange, disabled }) {
  const { t } = useTranslation('competitions');
  return (
    <div className="space-y-2">
      <Label htmlFor="cf-deadline">{t('form.deadline')}</Label>
      <Input
        id="cf-deadline"
        type="datetime-local"
        value={form.registration_deadline}
        onChange={(e) => onChange({ registration_deadline: e.target.value })}
        disabled={disabled}
      />
      <p className="text-xs text-muted-foreground">{t('form.deadlineHint')}</p>
    </div>
  );
}
