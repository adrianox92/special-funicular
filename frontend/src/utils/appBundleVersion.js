/**
 * CRA inyecta /static/js/main.<hash>.js en el index.html de cada build.
 * Comparar ese hash con el de la página en memoria dice si hay un deploy nuevo.
 */

const MAIN_SCRIPT = /\/static\/js\/main\.([^/"']+)\.js/;

export function mainBundleHash(htmlOrSrc) {
  if (htmlOrSrc == null) return null;
  const match = String(htmlOrSrc).match(MAIN_SCRIPT);
  return match ? match[1] : null;
}

export function bundleUpdateAvailable(currentSrc, remoteHtml) {
  const current = mainBundleHash(currentSrc);
  const remote = mainBundleHash(remoteHtml);
  if (!current || !remote) return false;
  return current !== remote;
}
