import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Copy } from 'lucide-react';
import axios from '../../lib/axios';
import { Alert, AlertDescription } from '../ui/alert';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Switch } from '../ui/switch';
import { competitionDetailPath } from '../../utils/competitionRoutes';

/**
 * Duplica una competición: misma configuración, categorías, reglas y tramos.
 * Los pilotos se copian solo si se marca la opción. La copia nace en borrador.
 */
export default function DuplicateCompetitionDialog({ competition, open, onOpenChange }) {
  const { t } = useTranslation('competitions');
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [includeParticipants, setIncludeParticipants] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (open && competition) {
      setName(t('duplicate.defaultName', { name: competition.name }).slice(0, 200));
      setIncludeParticipants(false);
      setError(null);
    }
  }, [open, competition, t]);

  const submit = async () => {
    if (!name.trim()) {
      setError(t('form.errors.name'));
      return;
    }
    try {
      setSaving(true);
      setError(null);
      const { data } = await axios.post(`/competitions/${competition.id}/duplicate`, {
        name: name.trim(),
        include_participants: includeParticipants,
      });
      toast.success(t('duplicate.done'));
      onOpenChange(false);
      navigate(competitionDetailPath(data.competition.id, { section: 'settings' }));
    } catch (err) {
      setError(err.response?.data?.error || t('duplicate.error'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="max-w-md">
        <DialogHeader className="text-left">
          <DialogTitle>{t('duplicate.title')}</DialogTitle>
          <DialogDescription>{t('duplicate.description')}</DialogDescription>
        </DialogHeader>

        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="dup-name">{t('form.name')}</Label>
            <Input
              id="dup-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={200}
              disabled={saving}
            />
          </div>
          <div className="flex items-start justify-between gap-3 rounded-md border p-3">
            <div className="space-y-1">
              <Label htmlFor="dup-participants">{t('duplicate.includeParticipants')}</Label>
              <p className="text-xs text-muted-foreground">{t('duplicate.includeParticipantsHint')}</p>
            </div>
            <Switch
              id="dup-participants"
              checked={includeParticipants}
              onCheckedChange={setIncludeParticipants}
              disabled={saving}
            />
          </div>
          <p className="text-xs text-muted-foreground">{t('duplicate.notCopied')}</p>
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            {t('duplicate.cancel')}
          </Button>
          <Button type="button" onClick={submit} disabled={saving}>
            <Copy className="size-4" />
            {saving ? t('duplicate.saving') : t('duplicate.submit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
