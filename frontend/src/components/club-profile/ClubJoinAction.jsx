import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, Clock, LogIn, Users } from 'lucide-react';
import { toast } from 'sonner';
import axios from '../../lib/axios';
import { useAuth } from '../../context/AuthContext';
import { Button } from '../ui/button';
import { Label } from '../ui/label';
import { Textarea } from '../ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';

const primaryClass = 'gap-2 bg-red-600 text-white hover:bg-red-700';
const ghostClass = 'gap-2 border-white/25 bg-white/5 text-white hover:bg-white/15 hover:text-white';

/**
 * Botón principal de la ficha pública según join_policy del club y el estado del visitante:
 * miembro → ir al club; libre → entrar; con aprobación → solicitar / pendiente; invitación → explicación.
 */
export default function ClubJoinAction({ club, viewer, onChanged }) {
  const { t } = useTranslation('clubs');
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [dialog, setDialog] = useState(null); // 'invite' | 'request'
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const policy = club.join_policy || 'invite';
  const clubPath = club.id ? `/clubs/${club.id}` : '/clubs';

  if (viewer?.is_member) {
    return (
      <Button size="lg" className={primaryClass} asChild>
        <Link to={clubPath}>
          <CheckCircle2 className="size-4" />
          {t('publicProfile.goToClub')}
        </Link>
      </Button>
    );
  }

  const goLogin = () => {
    navigate(`/login?returnUrl=${encodeURIComponent(`${location.pathname}${location.search}`)}`);
  };

  const submit = async (body) => {
    setBusy(true);
    try {
      const res = await axios.post(`/clubs/${club.id}/join-requests`, body || {});
      const status = res.data?.status;
      if (status === 'joined' || status === 'member') {
        toast.success(t('publicProfile.joined', { name: club.name }));
        navigate(clubPath);
        return;
      }
      toast.success(t('publicProfile.requestSent'));
      setDialog(null);
      setMessage('');
      onChanged?.();
    } catch (err) {
      toast.error(err.response?.data?.error || t('publicProfile.joinError'));
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    setBusy(true);
    try {
      await axios.delete(`/clubs/${club.id}/join-requests/mine`);
      toast.success(t('publicProfile.requestCancelled'));
      onChanged?.();
    } catch (err) {
      toast.error(err.response?.data?.error || t('publicProfile.joinError'));
    } finally {
      setBusy(false);
    }
  };

  let action;
  if (policy === 'approval' && viewer?.request_status === 'pending') {
    action = (
      <>
        <Button size="lg" className={primaryClass} disabled>
          <Clock className="size-4" />
          {t('publicProfile.requestPending')}
        </Button>
        <Button size="lg" variant="outline" className={ghostClass} disabled={busy} onClick={cancel}>
          {t('publicProfile.cancelRequest')}
        </Button>
      </>
    );
  } else if (policy === 'approval' && viewer?.request_status === 'rejected') {
    action = (
      <Button size="lg" className={primaryClass} disabled>
        {t('publicProfile.requestRejected')}
      </Button>
    );
  } else if ((policy === 'open' || policy === 'approval') && !user) {
    action = (
      <Button size="lg" className={primaryClass} onClick={goLogin}>
        <LogIn className="size-4" />
        {t('publicProfile.loginToJoin')}
      </Button>
    );
  } else if (policy === 'open') {
    action = (
      <Button size="lg" className={primaryClass} disabled={busy} onClick={() => submit()}>
        <Users className="size-4" />
        {t('publicProfile.join')}
      </Button>
    );
  } else if (policy === 'approval') {
    action = (
      <Button size="lg" className={primaryClass} onClick={() => setDialog('request')}>
        <Users className="size-4" />
        {t('publicProfile.requestJoin')}
      </Button>
    );
  } else {
    action = (
      <Button size="lg" className={primaryClass} onClick={() => setDialog('invite')}>
        <Users className="size-4" />
        {t('publicProfile.join')}
      </Button>
    );
  }

  return (
    <>
      {action}

      <Dialog open={dialog === 'invite'} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('publicProfile.joinTitle', { name: club.name })}</DialogTitle>
            <DialogDescription>{t('publicProfile.joinBody')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)}>
              {t('publicProfile.close')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === 'request'} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('publicProfile.requestTitle', { name: club.name })}</DialogTitle>
            <DialogDescription>{t('publicProfile.requestBody')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="club-join-message">{t('publicProfile.requestMessage')}</Label>
            <Textarea
              id="club-join-message"
              rows={3}
              maxLength={500}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={t('publicProfile.requestMessagePlaceholder')}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)}>
              {t('publicProfile.close')}
            </Button>
            <Button disabled={busy} onClick={() => submit({ message: message.trim() || null })}>
              {t('publicProfile.sendRequest')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
