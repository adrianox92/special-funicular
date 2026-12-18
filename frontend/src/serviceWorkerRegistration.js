// serviceWorkerRegistration.js

const updateListeners = new Set();
const watchedRegistrations = new WeakSet();

function notifyUpdateAvailable() {
  updateListeners.forEach((listener) => listener());
}

export function onAppUpdateAvailable(listener) {
  updateListeners.add(listener);
  return () => updateListeners.delete(listener);
}

function watchRegistration(registration) {
  if (registration.waiting && navigator.serviceWorker.controller) {
    notifyUpdateAvailable();
  }
  if (watchedRegistrations.has(registration)) return;
  watchedRegistrations.add(registration);
  registration.addEventListener('updatefound', () => {
    const installingWorker = registration.installing;
    if (installingWorker == null) return;
    installingWorker.onstatechange = () => {
      if (installingWorker.state === 'installed' && navigator.serviceWorker.controller) {
        notifyUpdateAvailable();
      }
    };
  });
}

/** Pide al navegador que compare el service worker con el del servidor. */
export function checkForServiceWorkerUpdate() {
  if (!('serviceWorker' in navigator)) return Promise.resolve();
  return navigator.serviceWorker.getRegistration()
    .then((registration) => {
      if (!registration) return null;
      watchRegistration(registration);
      return registration.update();
    })
    .catch(() => null);
}

/**
 * Activa el worker en espera, si lo hay, y recarga para cargar el bundle nuevo.
 * Si el worker ya está activo, recarga igual.
 */
export function applyPendingUpdate() {
  const reload = () => window.location.reload();
  if (!('serviceWorker' in navigator)) {
    reload();
    return;
  }
  navigator.serviceWorker.getRegistration()
    .then((registration) => {
      const waiting = registration && registration.waiting;
      if (!waiting) {
        reload();
        return;
      }
      let reloaded = false;
      const once = () => {
        if (reloaded) return;
        reloaded = true;
        reload();
      };
      navigator.serviceWorker.addEventListener('controllerchange', once);
      waiting.postMessage({ type: 'SKIP_WAITING' });
      window.setTimeout(once, 1000);
    })
    .catch(() => reload());
}

export function register() {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      const swUrl = `${process.env.PUBLIC_URL}/service-worker.js`;

      navigator.serviceWorker
        .register(swUrl)
        .then((registration) => {
          watchRegistration(registration);
        })
        .catch((registrationError) => {
          console.error('Service Worker registration failed: ', registrationError);
        });
    });
  }
}

export function unregister() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.ready
      .then(registration => {
        registration.unregister();
      })
      .catch(error => {
        console.error(error.message);
      });
  }
}
