import React, { useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Smartphone } from 'lucide-react';
import { buildAppTimingDeepLink, isMobileDevice } from '../utils/appTimingLink';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Button } from '../components/ui/button';
import AppStoreBadge from '../components/AppStoreBadge';
import { useLapTimerPremium } from '../hooks/useLapTimerPremium';
import LapTimerPremiumNotice from '../components/LapTimerPremiumNotice';

export default function AppTimingRedirect() {
  const { t } = useTranslation('common');
  const { isPremium, loading: premiumLoading } = useLapTimerPremium();
  const [searchParams] = useSearchParams();

  const vehicleId = searchParams.get('vehicle_id') || '';
  const circuitId = searchParams.get('circuit_id') || '';
  const lane = searchParams.get('lane') || '';
  const guided = searchParams.get('guided') !== '0';
  const isMobile = isMobileDevice();

  const deepLink = useMemo(
    () =>
      vehicleId
        ? buildAppTimingDeepLink({
            vehicleId,
            circuitId: circuitId || undefined,
            lane: lane || undefined,
            guided,
          })
        : null,
    [vehicleId, circuitId, lane, guided],
  );

  // En el ordenador no hay app que abrir: se explica cómo seguir en el móvil.
  useEffect(() => {
    if (!isMobile || !deepLink) return;
    window.location.href = deepLink;
  }, [deepLink, isMobile]);

  return (
    <div className="min-h-[60vh] flex items-center justify-center p-4">
      <Card className="max-w-md w-full">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <Smartphone className="size-5" aria-hidden />
            {t('training.openInApp')}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-sm text-muted-foreground">
          {!deepLink ? (
            <p>{t('training.redirectNoVehicle')}</p>
          ) : (
            <>
              <p>{t(isMobile ? 'training.redirectMobile' : 'training.redirectDesktop')}</p>
              {!premiumLoading && !isPremium && guided && <LapTimerPremiumNotice compact />}
              {isMobile && (
                <Button asChild className="w-full">
                  <a href={deepLink}>{t('training.redirectOpen')}</a>
                </Button>
              )}
            </>
          )}
          <div className="space-y-3 border-t pt-4">
            <p>{t('training.getApp')}</p>
            <AppStoreBadge />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
