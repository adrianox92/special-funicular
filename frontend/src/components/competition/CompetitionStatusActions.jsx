import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import axios from '../../lib/axios';
import { Button } from '../ui/button';
import ConfirmDialog from './ConfirmDialog';

/** Siguiente acción manual según el estado (ver backend/lib/competitionLifecycle.js). */
const NEXT_ACTION = {
  draft: { to: 'published', key: 'publish', variant: 'secondary' },
  published: { to: 'draft', key: 'unpublish', variant: 'outline' },
  running: { to: 'closed', key: 'close', variant: 'destructive' },
  closed: { to: 'published', key: 'reopen', variant: 'outline' },
};

/**
 * Botón único de cambio de estado con confirmación y explicación de lo que implica.
 */
export default function CompetitionStatusActions({ competitionId, status, onChanged, size = 'sm', className }) {
  const { t } = useTranslation('competitions');
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const action = NEXT_ACTION[status || 'published'];
  if (!action) return null;

  const confirm = async () => {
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

  return (
    <>
      <Button
        type="button"
        size={size}
        variant={action.variant}
        className={className}
        onClick={() => setOpen(true)}
      >
        {t(`detail.${action.key}`)}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={t(`statusActions.${action.key}.title`)}
        description={t(`statusActions.${action.key}.description`)}
        confirmLabel={t(`statusActions.${action.key}.confirm`)}
        destructive={action.key === 'close'}
        confirmDisabled={saving}
        onConfirm={confirm}
      />
    </>
  );
}
