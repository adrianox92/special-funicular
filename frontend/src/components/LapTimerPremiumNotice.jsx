import React from 'react';
import { useTranslation } from 'react-i18next';
import { Crown } from 'lucide-react';
import { cn } from '../lib/utils';

export default function LapTimerPremiumNotice({ className, compact = false }) {
  const { t } = useTranslation('common');
  return (
    <div
      className={cn(
        'rounded-md border border-amber-500/30 bg-amber-50/80 dark:bg-amber-950/20 flex gap-2',
        compact ? 'p-3 text-xs' : 'p-3 text-sm',
        className,
      )}
    >
      <Crown
        className={cn(
          'shrink-0 text-amber-600 dark:text-amber-400',
          compact ? 'size-3.5 mt-0.5' : 'size-4 mt-0.5',
        )}
        aria-hidden
      />
      <p className="text-muted-foreground">{t('training.premiumNotice')}</p>
    </div>
  );
}
