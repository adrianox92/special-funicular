import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Play } from 'lucide-react';
import axios from '../../lib/axios';
import { Button } from '../ui/button';
import ConfirmDialog from './ConfirmDialog';

/** Acciones manuales de estado (ver backend/lib/competitionLifecycle.js). */
export const STATUS_ACTIONS = {
  publish: { to: 'published', variant: 'secondary' },
  start: { to: 'running', variant: 'default', icon: Play },
  unpublish: { to: 'draft', variant: 'outline' },
  close: { to: 'closed', variant: 'destructive' },
  reopen: { to: 'published', variant: 'outline' },
};

/** Acción principal según el estado. */
export const PRIMARY_ACTION = {
  draft: 'publish',
  published: 'start',
  running: 'close',
  closed: 'reopen',
};

/** Acción secundaria (va en el menú de la cabecera). */
export const SECONDARY_ACTION = {
  published: 'unpublish',
};

/**
 * Hook: cambia el estado tras confirmar. Devuelve el diálogo listo para renderizar.
 */
export function useStatusAction({ competitionId, actionKey, onChanged }) {
  const { t } = useTranslation('competitions');
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const action = actionKey ? STATUS_ACTIONS[actionKey] : null;

  const confirm = async () => {
    if (!action) return;
    try {
      setSaving(true);
      await axios.patch(`/competitions/${competitionId}/status`, { status: action.to });
      toast.success(t('detail.statusUpdated'));
      setOpen(false);
      onChanged?.(action.to);
    } catch (err) {
      toast.error(err.response?.data?.error || t('detail.statusUpdateError'));
    } finally {
      setSaving(false);
    }
  };

  const dialog = action ? (
    <ConfirmDialog
      open={open}
      onOpenChange={setOpen}
      title={t(`statusActions.${actionKey}.title`)}
      description={t(`statusActions.${actionKey}.description`)}
      confirmLabel={t(`statusActions.${actionKey}.confirm`)}
      destructive={actionKey === 'close'}
      confirmDisabled={saving}
      onConfirm={confirm}
    />
  ) : null;

  return { action, openDialog: () => setOpen(true), dialog };
}

/**
 * Botón de la acción principal de estado, con confirmación que explica lo que implica.
 */
export default function CompetitionStatusActions({
  competitionId,
  status,
  actionKey,
  onChanged,
  size = 'sm',
  className,
  disabled = false,
  label,
}) {
  const { t } = useTranslation('competitions');
  const key = actionKey || PRIMARY_ACTION[status || 'published'];
  const { action, openDialog, dialog } = useStatusAction({ competitionId, actionKey: key, onChanged });
  if (!action) return null;
  const Icon = action.icon;

  return (
    <>
      <Button
        type="button"
        size={size}
        variant={action.variant}
        className={className}
        disabled={disabled}
        onClick={openDialog}
      >
        {Icon ? <Icon className="size-4" /> : null}
        {label || t(`detail.${key}`)}
      </Button>
      {dialog}
    </>
  );
}
