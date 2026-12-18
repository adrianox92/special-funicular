import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button } from './ui/button';
import { stripLocalePrefix } from '../i18n/localeUtils';
import { bundleUpdateAvailable } from '../utils/appBundleVersion';
import { applyPendingUpdate, checkForServiceWorkerUpdate, onAppUpdateAvailable } from '../serviceWorkerRegistration';

const CHECK_MS = 30 * 60 * 1000;

function isBroadcastRoute(pathname) {
  const path = stripLocalePrefix(pathname);
  return (
    path.startsWith('/competitions/presentation/')
    || path.startsWith('/competitions/status/')
  );
}

function currentMainScriptSrc() {
  const el = document.querySelector('script[src*="/static/js/main."]');
  return el ? el.getAttribute('src') || '' : '';
}

async function remoteBundleIsNewer() {
  const response = await fetch(`${process.env.PUBLIC_URL || ''}/index.html`, { cache: 'no-store' });
  if (!response.ok) return false;
  const html = await response.text();
  return bundleUpdateAvailable(currentMainScriptSrc(), html);
}

export default function PwaUpdateBar() {
  const location = useLocation();
  const { t } = useTranslation('common');
  const [available, setAvailable] = useState(false);
  const [bottomOffset, setBottomOffset] = useState(0);
  const broadcast = isBroadcastRoute(location.pathname);

  useEffect(() => {
    if (broadcast) return undefined;
    let timer = 0;
    let cancelled = false;
    const mark = () => {
      if (!cancelled) setAvailable(true);
    };

    const check = async (force) => {
      if (!force && document.visibilityState === 'hidden') return;
      try {
        await checkForServiceWorkerUpdate();
        if (await remoteBundleIsNewer()) mark();
      } catch {
        /* sin red no se muestra el aviso */
      }
    };

    check(true);
    timer = window.setInterval(check, CHECK_MS);
    const unsubscribe = onAppUpdateAvailable(mark);
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      unsubscribe();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [broadcast]);

  useEffect(() => {
    if (!available || broadcast) return undefined;
    const banner = document.querySelector('[data-cookie-banner]');
    if (!banner) {
      setBottomOffset(0);
      return undefined;
    }
    const measure = () => setBottomOffset(banner.getBoundingClientRect().height);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(banner);
    return () => observer.disconnect();
  }, [available, broadcast]);

  if (!available || broadcast) return null;

  return (
    <div
      className={`pointer-events-none fixed inset-x-0 z-[60] p-3 ${bottomOffset > 0 ? '' : 'pb-[max(0.75rem,env(safe-area-inset-bottom))]'}`}
      style={{ bottom: bottomOffset }}
      role="region"
      aria-label={t('appUpdate.region')}
    >
      <div className="pointer-events-auto mx-auto flex max-w-4xl items-center justify-between gap-3 rounded-md border bg-card/95 p-3 shadow-lg backdrop-blur supports-[backdrop-filter]:bg-card/80">
        <p className="text-sm text-foreground">{t('appUpdate.message')}</p>
        <Button type="button" size="sm" className="shrink-0" onClick={applyPendingUpdate}>
          {t('appUpdate.action')}
        </Button>
      </div>
    </div>
  );
}
