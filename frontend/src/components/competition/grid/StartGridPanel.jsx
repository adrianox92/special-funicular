import React from 'react';
import { useTranslation } from 'react-i18next';
import { Lock } from 'lucide-react';
import { Alert, AlertDescription } from '../../ui/alert';
import { normalizeGrid } from '../../../utils/startGrid';
import StartOrderCard from './StartOrderCard';
import HeatsCard from './HeatsCard';

/**
 * Pestaña «Parrilla». No guarda estado de datos: cada cambio sube con la lista en orden de salida
 * y los ajustes, y quien la usa los guarda.
 */
export default function StartGridPanel({ competition, participants, categoryName, canManage, onChange, onOpenSettings }) {
  const { t } = useTranslation('competitions');
  const locked = competition?.status === 'running' || competition?.status === 'closed';
  const grid = normalizeGrid(competition?.start_grid);

  if (!participants.length) {
    return <p className="py-8 text-center text-sm text-muted-foreground">{t('grid.empty')}</p>;
  }

  const shared = { participants, grid, categoryName, editable: canManage && !locked, onChange };
  return (
    <div className="space-y-4">
      {canManage && locked && (
        <Alert>
          <Lock className="size-4" />
          <AlertDescription>{t('grid.locked')}</AlertDescription>
        </Alert>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <StartOrderCard {...shared} />
        <HeatsCard {...shared} competition={competition} onOpenSettings={onOpenSettings} />
      </div>
    </div>
  );
}
