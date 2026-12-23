/** Ficha de Slot Lap Timer en el App Store (iPhone). */
export const LAP_TIMER_APP_STORE_URL =
  'https://apps.apple.com/es/app/slotdatabase-lap-timer/id6780852806';

/** iPhone o iPad (que se identifica como un Mac con pantalla táctil). */
export function isIosDevice() {
  return (
    /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (/Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
  );
}

export function isMobileDevice() {
  return isIosDevice() || /Android/i.test(navigator.userAgent);
}

/**
 * Enlace para cronometrar: en iOS abre la app directamente; en el resto lleva a
 * la página que explica cómo seguir en el móvil. Sin circuito no hay referencia
 * para el entrenamiento guiado, así que la app se abre solo con el coche.
 */
export function getStartTimingLink({ vehicleId, circuitId, lane }) {
  const params = {
    vehicleId,
    circuitId: circuitId || undefined,
    lane: circuitId ? lane : undefined,
    guided: Boolean(circuitId),
  };
  return isIosDevice()
    ? { href: buildAppTimingDeepLink(params), opensApp: true }
    : { href: buildAppTimingRedirectUrl(params), opensApp: false };
}

/**
 * URL web de redirección hacia Slot Lap Timer (custom scheme).
 * @param {{ vehicleId: string, circuitId?: string|null, lane?: string|null, guided?: boolean }} params
 * @returns {string}
 */
export function buildAppTimingRedirectUrl({ vehicleId, circuitId, lane, guided = true }) {
  const params = new URLSearchParams();
  params.set('vehicle_id', vehicleId);
  if (circuitId) params.set('circuit_id', circuitId);
  if (lane != null && lane !== '' && lane !== 'Sin carril') {
    params.set('lane', String(lane));
  }
  params.set('guided', guided ? '1' : '0');
  return `/app/timing?${params.toString()}`;
}

/**
 * Deep link nativo slotdatabase://
 * @param {{ vehicleId: string, circuitId?: string|null, lane?: string|null, guided?: boolean }} params
 * @returns {string}
 */
export function buildAppTimingDeepLink({ vehicleId, circuitId, lane, guided = true }) {
  const params = new URLSearchParams();
  params.set('vehicle_id', vehicleId);
  if (circuitId) params.set('circuit_id', circuitId);
  if (lane != null && lane !== '' && lane !== 'Sin carril') {
    params.set('lane', String(lane));
  }
  if (guided) params.set('guided', '1');
  return `slotdatabase://timing?${params.toString()}`;
}

export const DEFAULT_GUIDED_TARGET_MS = 200;
