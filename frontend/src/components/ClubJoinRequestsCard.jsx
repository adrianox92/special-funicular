import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, UserPlus, X } from 'lucide-react';
import { toast } from 'sonner';
import axios from '../lib/axios';
import { useLocale } from '../hooks/useLocale';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';

/**
 * Solicitudes para entrar en el club (política «con aprobación»). Solo se muestra si hay pendientes.
 */
export default function ClubJoinRequestsCard({ clubId, onDecided }) {
  const { t } = useTranslation('clubs');
  const { formatDate } = useLocale();
  const [requests, setRequests] = useState([]);
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async () => {
    try {
      const res = await axios.get(`/clubs/${clubId}/join-requests`);
      setRequests(res.data?.requests || []);
    } catch {
      // Sin migración aplicada o sin permiso: no se muestra la tarjeta.
      setRequests([]);
    }
  }, [clubId]);

  useEffect(() => {
    load();
  }, [load]);

  const decide = async (req, decision) => {
    setBusyId(req.id);
    try {
      await axios.post(`/clubs/${clubId}/join-requests/${req.id}/${decision}`);
      toast.success(t(decision === 'approve' ? 'joinRequests.approved' : 'joinRequests.rejected'));
      setRequests((list) => list.filter((r) => r.id !== req.id));
      if (decision === 'approve') onDecided?.();
    } catch (err) {
      toast.error(err.response?.data?.error || t('joinRequests.error'));
    } finally {
      setBusyId(null);
    }
  };

  if (requests.length === 0) return null;

  return (
    <Card className="border-red-600/30">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <UserPlus className="size-4 text-red-600" />
          {t('joinRequests.title')}
          <Badge variant="secondary">{requests.length}</Badge>
        </CardTitle>
        <CardDescription>{t('joinRequests.description')}</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="divide-y">
          {requests.map((req) => (
            <li key={req.id} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="truncate font-medium">{req.email || req.user_id}</p>
                <p className="text-xs text-muted-foreground">
                  {t('joinRequests.requestedOn', { date: formatDate(req.created_at) })}
                </p>
                {req.message ? (
                  <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">«{req.message}»</p>
                ) : null}
              </div>
              <div className="flex shrink-0 gap-2">
                <Button size="sm" disabled={busyId === req.id} onClick={() => decide(req, 'approve')}>
                  <Check className="size-4" />
                  {t('joinRequests.approve')}
                </Button>
                <Button size="sm" variant="outline" disabled={busyId === req.id} onClick={() => decide(req, 'reject')}>
                  <X className="size-4" />
                  {t('joinRequests.reject')}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
