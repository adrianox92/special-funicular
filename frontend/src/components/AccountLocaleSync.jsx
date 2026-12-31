import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { normalizeLocale } from '../i18n/localeUtils';

/**
 * Guarda en la cuenta el idioma con el que se ve la web, que es el de los emails.
 * Cubre el selector y también las rutas que fijan idioma (/catalogo, /de/katalog…).
 */
export default function AccountLocaleSync() {
  const { user } = useAuth();
  const { i18n } = useTranslation();
  const attempted = useRef(null);
  const locale = normalizeLocale(i18n.language);
  const userId = user?.id;
  const saved = user?.user_metadata?.locale;

  useEffect(() => {
    if (!userId || saved === locale) return;
    const key = `${userId}:${locale}`;
    if (attempted.current === key) return;
    attempted.current = key;
    supabase.auth.updateUser({ data: { locale } }).catch(() => {});
  }, [userId, saved, locale]);

  return null;
}
