import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import axios from '../../../lib/axios';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../ui/dialog';

export default function PenaltyDialog({ timing, onOpenChange, onSaved, driverName }) {
  const { t } = useTranslation('competitions');
  const [value, setValue] = useState(0);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (timing) setValue(timing.penalty_seconds || 0);
  }, [timing]);

  const save = async () => {
    if (!timing) return;
    setSaving(true);
    try {
      await axios.patch(`/competitions/competition-timings/${timing.id}/penalty`, {
        penalty_seconds: Number(value),
      });
      onOpenChange(false);
      onSaved?.();
    } catch (err) {
      toast.error(err.response?.data?.error || t('timingsPage.penalty.saveError'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={Boolean(timing)} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('timingsPage.penalty.title')}</DialogTitle>
          {timing && (
            <DialogDescription>
              {t('timingsPage.penalty.subtitle', { name: driverName, n: timing.round_number })}
            </DialogDescription>
          )}
        </DialogHeader>
        <div className="space-y-2 py-2">
          <Label htmlFor="penalty">{t('timingsPage.penalty.label')}</Label>
          <Input
            id="penalty"
            type="number"
            inputMode="decimal"
            min="0"
            step="0.001"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            autoFocus
          />
          <p className="text-xs text-muted-foreground">{t('timingsPage.penalty.hint')}</p>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            {t('timingsPage.cancel')}
          </Button>
          <Button onClick={save} disabled={saving}>
            {saving ? t('timingsPage.saving') : t('timingsPage.penalty.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
