import React from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../ui/utils';

/** Un color por carril para reconocerlo de un vistazo; el número va siempre escrito. */
const LANE_COLORS = [
  'bg-red-600', 'bg-blue-600', 'bg-amber-500', 'bg-green-600',
  'bg-purple-600', 'bg-cyan-500', 'bg-pink-500', 'bg-orange-600',
];

export default function LaneLabel({ lane, className }) {
  const { t } = useTranslation('competitions');
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap text-sm', className)}>
      <span aria-hidden className={cn('size-2.5 shrink-0 rounded-full', LANE_COLORS[(lane - 1) % LANE_COLORS.length])} />
      {t('grid.lane', { n: lane })}
    </span>
  );
}
