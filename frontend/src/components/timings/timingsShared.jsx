import React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Trophy, MoreHorizontal, Wrench, BarChart3, Car, Trash2 } from 'lucide-react';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { cn } from '../../lib/utils';
import { formatDate, getIntlLocale } from '../../utils/formatUtils';
import { getRecordedFromLabel, isLapTimerSession } from '../../utils/recordedFromLabel';
import { hasLapData, hasSessionDetail } from '../../utils/timingsListModel';

export function formatShortDate(raw) {
  return formatDate(raw, { day: 'numeric', month: 'short' });
}

/** Hora de la sesión, solo si timing_date trae hora. */
export function formatSessionTime(raw) {
  if (!raw || !String(raw).includes('T')) return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleTimeString(getIntlLocale(), { hour: '2-digit', minute: '2-digit' });
}

export function formatSessionDateTime(raw) {
  const time = formatSessionTime(raw);
  return time ? `${formatShortDate(raw)} · ${time}` : formatShortDate(raw);
}

export function PositionBadge({ position }) {
  if (position === 1) {
    return (
      <span
        className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-amber-400/20 text-amber-600 dark:text-amber-400"
        aria-label="1"
      >
        <Trophy className="size-3.5" aria-hidden />
      </span>
    );
  }
  return (
    <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold tabular-nums">
      {position}
    </span>
  );
}

export function TrendIndicator({ value }) {
  const { t } = useTranslation('timings');
  if (value == null || !Number.isFinite(value) || value === 0) return null;
  const better = value < 0;
  const gap = Math.abs(value).toFixed(3);
  return (
    <span
      className={cn(
        'text-xs tabular-nums',
        better ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground',
      )}
      title={better ? t('list.trendBetter', { gap }) : t('list.trendWorse', { gap })}
    >
      {better ? '▼' : '▲'} {gap}
    </span>
  );
}

export function OriginBadge({ recordedFrom }) {
  const label = getRecordedFromLabel(recordedFrom);
  if (!label) return null;
  return (
    <Badge variant={isLapTimerSession(recordedFrom) ? 'default' : 'secondary'} className="text-[10px] font-medium">
      {label}
    </Badge>
  );
}

/**
 * Menú «⋯» de una sesión: reglaje/detalle, análisis, ver coche y eliminar.
 * `actions` = { openSetup, openAnalysis, requestDelete }.
 */
export function SessionActionsMenu({ session, actions, hideAnalysis = false }) {
  const { t } = useTranslation('timings');
  if (!session) return null;
  const showSetup = hasSessionDetail(session);
  const showAnalysis = !hideAnalysis && hasLapData(session);
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={t('list.actions.more')}>
          <MoreHorizontal className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        {showSetup && (
          <DropdownMenuItem onSelect={() => actions.openSetup(session)}>
            <Wrench className="mr-2 size-4" />
            {t('list.actions.setup')}
          </DropdownMenuItem>
        )}
        {showAnalysis && (
          <DropdownMenuItem onSelect={() => actions.openAnalysis(session)}>
            <BarChart3 className="mr-2 size-4" />
            {t('list.actions.analysis')}
          </DropdownMenuItem>
        )}
        {session.vehicle_id && (
          <DropdownMenuItem asChild>
            <Link to={`/vehicles/${session.vehicle_id}`}>
              <Car className="mr-2 size-4" />
              {t('list.actions.vehicle')}
            </Link>
          </DropdownMenuItem>
        )}
        {session.id != null && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="text-destructive focus:text-destructive"
              onSelect={() => actions.requestDelete(session.vehicle_id, session.id)}
            >
              <Trash2 className="mr-2 size-4" />
              {t('list.actions.delete')}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
