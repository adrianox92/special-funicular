import React from 'react';
import { useTranslation } from 'react-i18next';
import StartTimingButton from './StartTimingButton';

/**
 * Enlace a entrenamiento guiado sin peticiones API (sustituye LapTimerTrainingCard compact).
 */
export default function LapTimerTrainingLink({ vehicleId, circuitId, lane }) {
  const { t } = useTranslation('common');

  if (!vehicleId || !circuitId) return null;

  return (
    <StartTimingButton
      vehicleId={vehicleId}
      circuitId={circuitId}
      lane={lane}
      variant="outline"
      size="sm"
      title={t('training.compactTitle')}
    >
      {t('training.lapTimerBtn')}
    </StartTimingButton>
  );
}
