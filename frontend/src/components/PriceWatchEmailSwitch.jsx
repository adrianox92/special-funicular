import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { Label } from './ui/label';
import { Switch } from './ui/switch';

/** Misma clave que EMAIL_PREF_KEY en backend/lib/priceWatchMailer.js. Solo `false` lo desactiva. */
const PREF_KEY = 'price_watch_email_enabled';

export default function PriceWatchEmailSwitch() {
  const { t } = useTranslation('vehicles');
  const { user } = useAuth();
  const [enabled, setEnabled] = useState(user?.user_metadata?.[PREF_KEY] !== false);
  const [saving, setSaving] = useState(false);

  // La sesión guardada no se entera de una baja hecha desde el correo.
  useEffect(() => {
    let cancelled = false;
    supabase.auth.getUser().then(({ data }) => {
      if (!cancelled && data?.user) setEnabled(data.user.user_metadata?.[PREF_KEY] !== false);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const save = async (next) => {
    setSaving(true);
    try {
      const { error } = await supabase.auth.updateUser({ data: { [PREF_KEY]: next } });
      if (error) throw error;
      setEnabled(next);
      toast.success(t(next ? 'alerts.emailOn' : 'alerts.emailOff'));
    } catch (error) {
      console.error(error);
      toast.error(t('alerts.emailError'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex items-start justify-between gap-4 rounded-lg border p-4">
      <div className="space-y-1">
        <Label htmlFor="price-watch-email">{t('alerts.emailLabel')}</Label>
        <p id="price-watch-email-hint" className="text-sm text-muted-foreground">{t('alerts.emailHint')}</p>
      </div>
      <Switch
        id="price-watch-email"
        aria-describedby="price-watch-email-hint"
        checked={enabled}
        disabled={saving}
        onCheckedChange={save}
      />
    </div>
  );
}
