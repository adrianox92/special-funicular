import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Lightbulb, X } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '../ui/alert';
import { Button } from '../ui/button';
import { cn } from '../../lib/utils';
import { useOnboardingStatus } from '../../context/OnboardingContext';

export const ONBOARDING_TIP_IDS = ['garage', 'modifications', 'circuits', 'session'];

const storageKey = (id) => `sdb.onboardingTip.${id}`;

export function isTipDismissed(id) {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(storageKey(id)) === '1';
  } catch {
    return false;
  }
}

function persistDismiss(id) {
  try {
    localStorage.setItem(storageKey(id), '1');
  } catch {
    /* modo privado / cuota: el consejo volverá a salir */
  }
}

/**
 * Consejo de primeros pasos para una página concreta. Solo se ve mientras el
 * usuario no ha terminado el onboarding y hasta que lo cierra.
 */
const OnboardingTip = ({ id, className, force = false }) => {
  const { t } = useTranslation('onboarding');
  const { showTips } = useOnboardingStatus();
  const [hidden, setHidden] = useState(() => isTipDismissed(id));

  if (hidden || (!showTips && !force)) return null;

  const linkTo = t(`tips.${id}.linkTo`, { defaultValue: '' });

  const handleDismiss = () => {
    persistDismiss(id);
    setHidden(true);
  };

  return (
    <Alert
      className={cn('border-primary/30 bg-primary/5 pr-12', className)}
      data-testid={`onboarding-tip-${id}`}
      role="note"
    >
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="absolute right-2 top-2 h-7 w-7"
        onClick={handleDismiss}
        aria-label={t('tips.dismiss')}
        data-testid={`onboarding-tip-dismiss-${id}`}
      >
        <X className="size-4" />
      </Button>
      <Lightbulb className="size-4 !text-primary" aria-hidden />
      <AlertTitle>{t(`tips.${id}.title`)}</AlertTitle>
      <AlertDescription className="text-muted-foreground">
        {t(`tips.${id}.body`)}
        {linkTo ? (
          <>
            {' '}
            <Link to={linkTo} className="font-medium text-primary hover:underline">
              {t(`tips.${id}.linkLabel`)}
            </Link>
          </>
        ) : null}
      </AlertDescription>
    </Alert>
  );
};

export default OnboardingTip;
