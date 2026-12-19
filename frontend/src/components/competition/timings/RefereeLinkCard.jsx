import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ClipboardCopy, Link2, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import axios from '../../../lib/axios';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Card, CardContent } from '../../ui/card';

/** Enlace sin cuenta para que un árbitro registre tiempos en pista. */
export default function RefereeLinkCard({ competitionId }) {
  const { t } = useTranslation('competitions');
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data } = await axios.get(`/competitions/${competitionId}/referee-link/status`);
      setStatus(data);
    } catch {
      setStatus({ enabled: false, referee_url: null });
    }
  }, [competitionId]);

  useEffect(() => {
    if (competitionId) load();
  }, [competitionId, load]);

  const run = async (action, successKey) => {
    try {
      setLoading(true);
      const { data } = await axios.post(`/competitions/${competitionId}/referee-link/${action}`);
      setStatus(data);
      toast.success(t(successKey));
    } catch (e) {
      toast.error(e.response?.data?.error || t('referee.actionError'));
    } finally {
      setLoading(false);
    }
  };

  const copy = async () => {
    const u = status?.referee_url;
    if (!u || !navigator.clipboard?.writeText) {
      toast.error(t('referee.nothingToCopy'));
      return;
    }
    try {
      await navigator.clipboard.writeText(u);
      toast.success(t('referee.copied'));
    } catch {
      toast.error(t('referee.copyError'));
    }
  };

  return (
    <Card className="border-border/60 bg-muted/20">
      <CardContent className="pt-6 space-y-3 text-sm">
        <div className="flex items-center gap-2 font-semibold">
          <Link2 className="size-4" />
          {t('referee.title')}
        </div>
        <p className="text-muted-foreground text-xs leading-relaxed">{t('referee.description')}</p>
        {loading && !status ? (
          <Loader2 className="size-6 animate-spin text-muted-foreground" />
        ) : status?.enabled && status.referee_url ? (
          <>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <Input readOnly value={status.referee_url} className="font-mono text-xs" />
              <Button type="button" variant="outline" size="sm" className="shrink-0" onClick={copy}>
                <ClipboardCopy className="size-4" />
                {t('referee.copy')}
              </Button>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => run('regenerate', 'referee.regenerated')}
                disabled={loading}
              >
                {t('referee.regenerate')}
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={() => run('disable', 'referee.disabled')}
                disabled={loading}
              >
                {t('referee.disable')}
              </Button>
            </div>
          </>
        ) : (
          <Button type="button" size="sm" onClick={() => run('enable', 'referee.enabled')} disabled={loading}>
            {t('referee.enable')}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
