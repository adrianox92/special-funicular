import React from 'react';
import { cn } from '../../../lib/utils';
import { describeGap } from '../../../utils/slotIntelligence';

/** Precio en tienda frente a lo pagado. No pinta nada si no se puede comparar. */
export default function PriceGap({ value, className }) {
  const gap = describeGap(value);
  if (!gap) return null;
  return (
    <span
      className={cn(
        'block text-xs',
        gap.direction < 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-muted-foreground',
        className,
      )}
    >
      {gap.text}
    </span>
  );
}
