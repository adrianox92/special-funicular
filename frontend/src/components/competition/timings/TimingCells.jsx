import React from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Flag, Pencil, Trash2 } from 'lucide-react';
import { Button } from '../../ui/button';
import { Badge } from '../../ui/badge';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../ui/tooltip';
import { secondsToTimeString } from './timingUtils';

/** Tiempo ajustado con aviso de penalización. */
export function AdjustedTime({ baseLabel, adjustedSeconds, penalty }) {
  const { t } = useTranslation('competitions');
  if (penalty > 0) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="cursor-pointer">
            {secondsToTimeString(adjustedSeconds)}{' '}
            <AlertTriangle className="inline size-3.5 align-middle text-amber-600" aria-hidden />
          </span>
        </TooltipTrigger>
        <TooltipContent>
          {t('timingsPage.penaltyTooltip', { base: baseLabel, penalty: penalty.toFixed(3) })}
        </TooltipContent>
      </Tooltip>
    );
  }
  return <span>{secondsToTimeString(adjustedSeconds)}</span>;
}

export function NpBadge({ long = false }) {
  const { t } = useTranslation('competitions');
  return (
    <Badge variant="secondary" className="bg-muted text-muted-foreground">
      {long ? t('timingsPage.npLong') : t('timingsPage.np')}
    </Badge>
  );
}

/** Acciones de organizador sobre un tiempo: editar, penalizar, eliminar. */
export function TimingRowActions({ timing, disabled, onEdit, onPenalty, onDelete }) {
  const { t } = useTranslation('competitions');
  const isDnp = Boolean(timing.did_not_participate);
  return (
    <div className="flex items-center justify-center gap-1">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="size-8"
            aria-label={t('timingsPage.actions.edit')}
            onClick={() => onEdit(timing)}
            disabled={disabled}
          >
            <Pencil className="size-4" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{t('timingsPage.actions.edit')}</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex">
            <Button
              variant="ghost"
              size="icon"
              className="size-8 text-amber-600"
              aria-label={t('timingsPage.actions.penalty')}
              onClick={() => onPenalty(timing)}
              disabled={disabled || isDnp}
            >
              <Flag className="size-4" />
            </Button>
          </span>
        </TooltipTrigger>
        <TooltipContent>
          {isDnp ? t('timingsPage.actions.penaltyNotForNp') : t('timingsPage.actions.penalty')}
        </TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 text-destructive"
            aria-label={t('timingsPage.actions.delete')}
            onClick={() => onDelete(timing)}
            disabled={disabled}
          >
            <Trash2 className="size-4" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{t('timingsPage.actions.delete')}</TooltipContent>
      </Tooltip>
    </div>
  );
}
