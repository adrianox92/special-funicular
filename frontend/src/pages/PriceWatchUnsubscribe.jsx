import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import api from '../lib/axios';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Alert, AlertDescription } from '../components/ui/alert';
import { Button } from '../components/ui/button';

/** Baja del email de «Lo busco». Pide confirmar para que abrir el enlace no baste. */
export default function PriceWatchUnsubscribe() {
  const { t } = useTranslation('vehicles');
  const [searchParams] = useSearchParams();
  const token = searchParams.get('u') || '';
  const [status, setStatus] = useState(token ? 'ask' : 'invalid');

  const confirm = async () => {
    setStatus('saving');
    try {
      await api.post('/public/price-watch-email/unsubscribe', { token });
      setStatus('done');
    } catch (error) {
      setStatus([400, 404].includes(error.response?.status) ? 'invalid' : 'error');
    }
  };

  return (
    <div className="flex justify-center items-center min-h-[60vh] py-12 px-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>{t('alerts.unsubscribeTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {status === 'done' && (
            <Alert><AlertDescription>{t('alerts.unsubscribeDone')}</AlertDescription></Alert>
          )}
          {status === 'invalid' && (
            <Alert variant="destructive"><AlertDescription>{t('alerts.unsubscribeInvalid')}</AlertDescription></Alert>
          )}
          {status === 'error' && (
            <Alert variant="destructive"><AlertDescription>{t('alerts.unsubscribeError')}</AlertDescription></Alert>
          )}
          {['ask', 'saving', 'error'].includes(status) ? (
            <>
              <p className="text-sm text-muted-foreground">{t('alerts.unsubscribeBody')}</p>
              <Button onClick={confirm} disabled={status === 'saving'}>
                {t(status === 'saving' ? 'alerts.unsubscribeSaving' : 'alerts.unsubscribeConfirm')}
              </Button>
            </>
          ) : (
            <Button asChild variant="outline">
              <Link to="/vehicles/alerts">{t('alerts.unsubscribeAlerts')}</Link>
            </Button>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
