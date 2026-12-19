import React from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { Switch } from '../../ui/switch';
import { Button } from '../../ui/button';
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
    num_lanes: '',
    heat_mode: '',
    lane_rotation: false,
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
    num_lanes: c?.num_lanes != null ? String(c.num_lanes) : '',
    heat_mode: c?.heat_mode || '',
    lane_rotation: Boolean(c?.lane_rotation),
  };
}

/** Las vueltas fijas solo aplican con una ronda y sin multi-tramo. */
export function lapsEnabled(form) {
  return !form.is_multi_stage && parseInt(form.rounds || '1', 10) <= 1;
}

/**
 * Cuerpo para POST/PUT /competitions a partir del formulario.
 * Fecha, hora, lugar, carriles y formato de mangas solo se envían si tienen valor, salvo con
 * includeEmptyEvent (Ajustes, para poder borrarlos), así crear sigue funcionando sin la migración.
 */
export function formToPayload(form, { includeEmptyEvent = false } = {}) {
  const event = {
    event_date: form.event_date || null,
    start_time: form.event_date && form.start_time ? form.start_time : null,
    location: form.location?.trim() || null,
  };
  const lanes = parseInt(form.num_lanes, 10);
  const heat = {
    num_lanes: Number.isFinite(lanes) && lanes > 0 ? lanes : null,
    heat_mode: form.heat_mode || null,
    lane_rotation: form.heat_mode === 'SIMULTANEOUS' ? Boolean(form.lane_rotation) : null,
  };
  const optional = { ...event, ...heat };
  const optionalPayload = includeEmptyEvent
    ? optional
    : Object.fromEntries(Object.entries(optional).filter(([, v]) => v != null));
  return {
    ...optionalPayload,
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

/** Rondas por piloto que implica el formato (null si no se puede saber). */
export function suggestedRoundsPerDriver(form, circuitLanes = null) {
  const lanes = parseInt(form.num_lanes, 10) || Number(circuitLanes) || null;
  if (form.heat_mode === 'RALLY') return lanes;
  if (form.heat_mode === 'SIMULTANEOUS') return form.lane_rotation ? lanes : 1;
  return null;
}

export function HeatFormatFields({ form, onChange, disabled, circuitLanes }) {
  const { t } = useTranslation('competitions');
  const suggested = suggestedRoundsPerDriver(form, circuitLanes);
  const rounds = parseInt(form.rounds || '0', 10);
  return (
    <div className="space-y-4 rounded-md border p-3">
      <div className="space-y-1">
        <p className="text-sm font-medium">{t('form.heatFormat.title')}</p>
        <p className="text-xs text-muted-foreground">{t('form.heatFormat.hint')}</p>
      </div>
      <div className="grid grid-cols-[auto_1fr] gap-3">
        <div className="space-y-2">
          <Label htmlFor="cf-lanes">{t('form.heatFormat.lanes')}</Label>
          <Input
            id="cf-lanes"
            type="number"
            inputMode="numeric"
            min="1"
            max="16"
            className="w-24"
            placeholder={circuitLanes ? String(circuitLanes) : '4'}
            value={form.num_lanes}
            onChange={(e) => onChange({ num_lanes: e.target.value })}
            disabled={disabled}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="cf-heat-mode">{t('form.heatFormat.mode')}</Label>
          <Select
            value={form.heat_mode || 'none'}
            onValueChange={(v) =>
              onChange({ heat_mode: v === 'none' ? '' : v, ...(v === 'SIMULTANEOUS' ? {} : { lane_rotation: false }) })
            }
            disabled={disabled}
          >
            <SelectTrigger id="cf-heat-mode">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">{t('form.heatFormat.modeNone')}</SelectItem>
              <SelectItem value="SIMULTANEOUS">{t('form.heatFormat.modeSimultaneous')}</SelectItem>
              <SelectItem value="RALLY">{t('form.heatFormat.modeRally')}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      {form.heat_mode && (
        <p className="text-xs text-muted-foreground">
          {form.heat_mode === 'RALLY' ? t('form.heatFormat.rallyHelp') : t('form.heatFormat.simultaneousHelp')}
        </p>
      )}
      {form.heat_mode === 'SIMULTANEOUS' && (
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <Label htmlFor="cf-rotation">{t('form.heatFormat.rotation')}</Label>
            <p className="text-xs text-muted-foreground">{t('form.heatFormat.rotationHint')}</p>
          </div>
          <Switch
            id="cf-rotation"
            checked={Boolean(form.lane_rotation)}
            onCheckedChange={(checked) => onChange({ lane_rotation: checked })}
            disabled={disabled}
          />
        </div>
      )}
      {suggested && suggested !== rounds && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted/60 px-3 py-2">
          <p className="text-xs">{t('form.heatFormat.suggestedRounds', { count: suggested })}</p>
          {!disabled && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onChange({ rounds: String(suggested), ...(suggested > 1 ? { laps_per_round: '' } : {}) })}
            >
              {t('form.heatFormat.useRounds', { count: suggested })}
            </Button>
          )}
        </div>
      )}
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
