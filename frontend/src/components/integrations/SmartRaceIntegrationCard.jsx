import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Check, Copy, Flag, RefreshCw, Unplug } from 'lucide-react';
import api from '../../lib/axios';
import { Button } from '../ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Alert, AlertDescription } from '../ui/alert';
import { Badge } from '../ui/badge';
import { Spinner } from '../ui/spinner';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog';
import { toIntlLocale } from '../../i18n/localeUtils';
import { formatDateTime } from './smartraceUi';

/** Bloque «Integraciones → SmartRace» del Perfil. */
export default function SmartRaceIntegrationCard() {
  const { t, i18n } = useTranslation('profile');
  const locale = toIntlLocale(i18n.language);
  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [copied, setCopied] = useState(false);
  const [freshUrl, setFreshUrl] = useState(null);
  const [confirm, setConfirm] = useState(null); // 'rotate' | 'revoke' | null
  const tRef = useRef(t);
  tRef.current = t;

  const load = useCallback(async () => {
    setError(null);
    try {
      const { data } = await api.get('/integrations/smartrace');
      setState(data);
    } catch (err) {
      setError(err.response?.data?.error || tRef.current('smartrace.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const issueToken = async () => {
    setBusy(true);
    setError(null);
    try {
      const { data } = await api.post('/integrations/smartrace/token');
      setFreshUrl(data.url);
      setState((prev) => ({ ...(prev || {}), ...data }));
    } catch (err) {
      setError(err.response?.data?.error || t('smartrace.connectFailed'));
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };

  const revoke = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.delete('/integrations/smartrace/token');
      setFreshUrl(null);
      setState((prev) => ({ ...(prev || {}), connected: false, url: null }));
    } catch (err) {
      setError(err.response?.data?.error || t('smartrace.revokeFailed'));
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };

  const url = freshUrl || state?.url || null;

  const copyUrl = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError(t('smartrace.copyFailed'));
    }
  };

  const connected = Boolean(state?.connected);
  const pending = state?.pending_sessions || 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Flag className="size-5" />
          {t('smartrace.title')}
          {connected && <Badge variant="secondary">{t('smartrace.connected')}</Badge>}
        </CardTitle>
        <CardDescription>{t('smartrace.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {loading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Spinner className="size-4" />
            {t('smartrace.loading')}
          </div>
        ) : !connected ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">{t('smartrace.notConnectedHint')}</p>
            <Button onClick={issueToken} disabled={busy}>
              {busy ? <Spinner className="size-4 mr-2" /> : <Flag className="size-4 mr-2" />}
              {t('smartrace.connect')}
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="smartrace-url">{t('smartrace.urlLabel')}</Label>
              {url ? (
                <div className="flex gap-2">
                  <Input id="smartrace-url" readOnly value={url} className="font-mono text-xs" onFocus={(e) => e.target.select()} />
                  <Button type="button" variant="outline" onClick={copyUrl} aria-label={t('smartrace.copy')}>
                    {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
                    <span className="ml-2 hidden sm:inline">{copied ? t('smartrace.copied') : t('smartrace.copy')}</span>
                  </Button>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {t('smartrace.urlHidden', { prefix: state?.key_prefix || '' })}
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                {state?.last_used_at
                  ? t('smartrace.lastUsed', { date: formatDateTime(state.last_used_at, locale) })
                  : t('smartrace.neverUsed')}
              </p>
            </div>

            <div className="rounded-md border bg-muted/40 p-3">
              <p className="text-sm font-medium mb-2">{t('smartrace.guideTitle')}</p>
              <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
                <li>{t('smartrace.guide1')}</li>
                <li>{t('smartrace.guide2')}</li>
                <li>{t('smartrace.guide3')}</li>
                <li>{t('smartrace.guide4')}</li>
              </ol>
            </div>

            {state?.open_session && (
              <Alert>
                <AlertDescription>
                  {t('smartrace.openSession', {
                    track: state.open_session.track_name || t('smartrace.unknownTrack'),
                    laps: state.open_session.lap_count || 0,
                  })}
                </AlertDescription>
              </Alert>
            )}

            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              <Button asChild>
                <Link to="/integrations/smartrace">
                  {t('smartrace.viewSessions')}
                  {pending > 0 && (
                    <Badge variant="secondary" className="ml-2">
                      {t('smartrace.pendingBadge', { count: pending })}
                    </Badge>
                  )}
                </Link>
              </Button>
              <Button variant="outline" onClick={() => setConfirm('rotate')} disabled={busy}>
                <RefreshCw className="size-4 mr-2" />
                {t('smartrace.rotate')}
              </Button>
              <Button variant="outline" className="text-destructive" onClick={() => setConfirm('revoke')} disabled={busy}>
                <Unplug className="size-4 mr-2" />
                {t('smartrace.revoke')}
              </Button>
            </div>
          </div>
        )}

        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
      </CardContent>

      <AlertDialog open={confirm != null} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirm === 'revoke' ? t('smartrace.revokeTitle') : t('smartrace.rotateTitle')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirm === 'revoke' ? t('smartrace.revokeBody') : t('smartrace.rotateBody')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>{t('smartrace.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={(e) => {
                e.preventDefault();
                if (confirm === 'revoke') revoke();
                else issueToken();
              }}
            >
              {confirm === 'revoke' ? t('smartrace.revoke') : t('smartrace.rotate')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
