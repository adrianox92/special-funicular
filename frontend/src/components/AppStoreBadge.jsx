import React from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '../lib/utils';
import { LAP_TIMER_APP_STORE_URL } from '../utils/appTimingLink';
import badgeDe from '../assets/app-store/de.svg';
import badgeEn from '../assets/app-store/en.svg';
import badgeEs from '../assets/app-store/es.svg';
import badgeIt from '../assets/app-store/it.svg';

/** Distintivos oficiales de Apple por idioma. No se traducen ni se modifican. */
const BADGES = { es: badgeEs, en: badgeEn, de: badgeDe, it: badgeIt };

/**
 * Botón oficial «Descargar en el App Store» de Slot Lap Timer.
 * Normas de Apple: 40 px de alto como mínimo, un cuarto del alto libre alrededor
 * y un solo distintivo por pantalla.
 * https://developer.apple.com/app-store/marketing/guidelines/
 */
export default function AppStoreBadge({ className }) {
  const { t, i18n } = useTranslation('common');
  const locale = i18n.language?.split('-')[0];

  return (
    <a
      href={LAP_TIMER_APP_STORE_URL}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        'inline-block w-fit shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background',
        className,
      )}
    >
      <img src={BADGES[locale] || badgeEn} alt={t('training.appStoreAlt')} className="block h-10 w-auto" />
    </a>
  );
}
