/**
 * Identifica al usuario en los clics de «Ver en tienda».
 *
 * El enlace /go/{code} es una navegación normal y no lleva Authorization. Al pulsar
 * se deja el token en una cookie que solo se envía a /go y caduca en segundos;
 * el backend la verifica (backend/routes/go.js) y guarda el usuario del clic.
 */
const COOKIE_NAME = 'sdb_click';
const MAX_AGE_SECONDS = 20;
const API_BASE = process.env.REACT_APP_API_URL || 'http://localhost:5001/api';

let accessToken = null;

/** Lo llama AuthProvider en cada cambio de sesión, también al cerrarla (null). */
export function setOfferClickToken(token) {
  accessToken = token || null;
}

function cookiePath() {
  if (process.env.NODE_ENV === 'production') return '/go';
  return `${new URL(API_BASE).pathname.replace(/\/$/, '')}/go`;
}

function identifyOfferClick() {
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  const maxAge = accessToken ? MAX_AGE_SECONDS : 0;
  document.cookie = `${COOKIE_NAME}=${accessToken || ''}; Path=${cookiePath()}; Max-Age=${maxAge}; SameSite=Lax${secure}`;
}

/** Props para cualquier <a href={offerHref(...)}>. onAuxClick cubre el botón central. */
export const offerClickProps = {
  onClick: identifyOfferClick,
  onAuxClick: identifyOfferClick,
};
