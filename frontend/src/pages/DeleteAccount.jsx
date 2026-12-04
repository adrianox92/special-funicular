import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import LegalDocumentLayout from '../components/LegalDocumentLayout';
import { useAuth } from '../context/AuthContext';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Textarea } from '../components/ui/textarea';
import { Alert, AlertDescription } from '../components/ui/alert';
import api, { invalidateApiAccessTokenCache } from '../lib/axios';
import { toast } from 'sonner';

/**
 * Página pública exigida por Google Play para solicitar el borrado de cuenta.
 * URL canónica: https://www.slotdatabase.es/eliminar-cuenta
 */
const DeleteAccount = () => {
  const { t } = useTranslation('legal');
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const [deleting, setDeleting] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [details, setDetails] = useState('');
  const [honeypot, setHoneypot] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleImmediateDelete = async () => {
    const ok = window.confirm(t('deleteAccount.confirmPrompt'));
    if (!ok) return;
    setDeleting(true);
    try {
      await api.post('/auth/account/delete', { confirm: true });
      invalidateApiAccessTokenCache();
      await logout();
      toast.success(t('deleteAccount.deleted'));
      navigate('/login', { replace: true });
    } catch (err) {
      const msg =
        err.response?.data?.error ||
        err.message ||
        t('deleteAccount.deleteError');
      toast.error(msg);
    } finally {
      setDeleting(false);
    }
  };

  const handleRequestSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const message = [
        t('deleteAccount.requestMessagePrefix'),
        details.trim() || t('deleteAccount.requestMessageDefault'),
      ].join('\n\n');
      await api.post('/public/contact', {
        name: name.trim(),
        email: email.trim(),
        message,
        website: honeypot,
      });
      toast.success(t('deleteAccount.requestSuccess'));
      setName('');
      setEmail('');
      setDetails('');
      setHoneypot('');
    } catch (err) {
      const data = err.response?.data;
      const msg =
        data?.error ||
        data?.errors?.[0]?.msg ||
        (err.message === 'Network Error'
          ? t('contact.networkError')
          : t('deleteAccount.requestError'));
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <LegalDocumentLayout title={t('deleteAccountTitle')}>
      <p className="text-sm text-muted-foreground leading-relaxed">
        {t('deleteAccount.intro')}
      </p>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold text-foreground">
          {t('deleteAccount.appTitle')}
        </h2>
        <p className="text-sm text-muted-foreground leading-relaxed">
          {t('deleteAccount.appBody')}
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold text-foreground">
          {t('deleteAccount.webTitle')}
        </h2>
        {user ? (
          <div className="space-y-3 max-w-lg">
            <p className="text-sm text-muted-foreground leading-relaxed">
              {t('deleteAccount.webSignedIn', { email: user.email || '—' })}
            </p>
            <Alert className="border-destructive/40">
              <AlertDescription className="text-sm text-muted-foreground">
                {t('deleteAccount.webWarning')}
              </AlertDescription>
            </Alert>
            <Button
              type="button"
              variant="destructive"
              disabled={deleting}
              onClick={handleImmediateDelete}
            >
              {deleting ? t('deleteAccount.deleting') : t('deleteAccount.deleteNow')}
            </Button>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground leading-relaxed">
            {t('deleteAccount.webSignedOut')}{' '}
            <Link to="/login" className="text-foreground underline underline-offset-4">
              {t('deleteAccount.loginLink')}
            </Link>
            .
          </p>
        )}
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-semibold text-foreground">
          {t('deleteAccount.requestTitle')}
        </h2>
        <p className="text-sm text-muted-foreground leading-relaxed">
          {t('deleteAccount.requestIntro')}
        </p>

        <form onSubmit={handleRequestSubmit} className="space-y-6 max-w-lg">
          <div className="hidden" aria-hidden="true">
            <label htmlFor="delete-website">{t('contact.honeypot')}</label>
            <input
              id="delete-website"
              name="website"
              type="text"
              tabIndex={-1}
              autoComplete="off"
              value={honeypot}
              onChange={(e) => setHoneypot(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="delete-name">{t('contact.name')}</Label>
            <Input
              id="delete-name"
              name="name"
              type="text"
              required
              maxLength={200}
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={submitting}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="delete-email">{t('deleteAccount.accountEmail')}</Label>
            <Input
              id="delete-email"
              name="email"
              type="email"
              required
              maxLength={320}
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={submitting}
            />
            <p className="text-xs text-muted-foreground">
              {t('deleteAccount.accountEmailHint')}
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="delete-details">{t('deleteAccount.details')}</Label>
            <Textarea
              id="delete-details"
              name="details"
              maxLength={10000}
              rows={4}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              disabled={submitting}
              placeholder={t('deleteAccount.detailsPlaceholder')}
            />
          </div>

          <Button type="submit" disabled={submitting}>
            {submitting ? t('deleteAccount.requestSending') : t('deleteAccount.requestSubmit')}
          </Button>
        </form>

        <Alert className="max-w-lg border-muted">
          <AlertDescription className="text-xs text-muted-foreground">
            {t('deleteAccount.privacyNote')}{' '}
            <Link to="/privacidad" className="underline underline-offset-4">
              {t('contact.privacyLink')}
            </Link>
            .
          </AlertDescription>
        </Alert>
      </section>
    </LegalDocumentLayout>
  );
};

export default DeleteAccount;
