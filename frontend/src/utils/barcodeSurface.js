/** Superficie que se envía a GET /catalog/lookup-ean. */
export function detectBarcodeSurface() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'desktop';
  const standalone = window.matchMedia('(display-mode: standalone)').matches
    || window.navigator.standalone === true;
  if (standalone) return 'mobile_pwa';
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const narrow = window.matchMedia('(max-width: 767px)').matches;
  if (coarse || narrow) return 'mobile_web';
  return 'desktop';
}

export function barcodeCameraUiAvailable() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(pointer: coarse)').matches
    || window.matchMedia('(max-width: 767px)').matches;
}

export function createScanSessionId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return '00000000-0000-4000-8000-000000000001';
}
