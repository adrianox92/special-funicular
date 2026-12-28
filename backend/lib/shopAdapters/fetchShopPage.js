const { execFile } = require('child_process');
const { isSlotmaniaUrl, fetchSlotmaniaPage } = require('./fetchSlotmaniaPage');

/** User-Agent identificable. Los adaptadores deben usarlo al pedir HTML de una tienda. */
const SHOP_USER_AGENT = 'SlotDatabaseCatalogBot/1.0 (+https://www.slotdatabase.es)';

function curlShopPage(url, timeoutMs = 12000) {
  const bin = process.platform === 'win32' ? 'curl.exe' : 'curl';
  const seconds = Math.max(1, Math.ceil(timeoutMs / 1000));
  return new Promise((resolve, reject) => {
    execFile(bin, [
      '-sS', '-L', '--max-redirs', '5', '--max-time', String(seconds),
      '-A', SHOP_USER_AGENT,
      '-H', 'Accept: text/html,application/xhtml+xml',
      '-w', '\n__SLOTDB_HTTP__%{http_code}',
      url,
    ], { maxBuffer: 3 * 1024 * 1024, windowsHide: true, encoding: 'utf8' }, (err, stdout) => {
      const output = String(stdout || '');
      const marker = '\n__SLOTDB_HTTP__';
      const at = output.lastIndexOf(marker);
      if (at < 0) {
        reject(err || new Error('curl sin código HTTP'));
        return;
      }
      resolve({
        status: Number(output.slice(at + marker.length).trim()),
        body: output.slice(0, at),
      });
    });
  });
}

/** Pausas antes de repetir una petición. A los pocos segundos la tienda suele haberse recuperado. */
const RETRY_DELAYS_MS = [3000, 10000];

function httpError(status) {
  return Object.assign(new Error(`HTTP ${status}`), { status });
}

/** Un corte, una espera agotada o un 5xx suelen pasarse solos. Un 403 o un 429, no: ahí no se insiste. */
function isTransientError(err) {
  return !err.status || err.status >= 500;
}

/**
 * GET de una página de tienda, con hasta dos reintentos si el fallo es pasajero.
 * 404 y 410 devuelven null (el producto ya no está). Otro estado HTTP lanza.
 * Un 403 de Node se reintenta con curl: Cloudflare deja pasar ese cliente
 * y bloquea el TLS de Node (Ministry of Hobby).
 * Slotmania usa un desafío gestionado: curl también recibe 403 y hace falta
 * Chrome para la primera página; las siguientes reutilizan la cookie.
 * @param {string} url
 * @param {{ fetchImpl?: typeof fetch, timeoutMs?: number, curlImpl?: typeof curlShopPage, browserImpl?: Function, retryDelaysMs?: number[], sleep?: (ms: number) => Promise<void> }} [opts]
 * @returns {Promise<string|null>}
 */
async function fetchShopPage(url, opts = {}) {
  if (isSlotmaniaUrl(url)) {
    return fetchSlotmaniaPage(url, opts);
  }
  const delays = opts.retryDelaysMs ?? RETRY_DELAYS_MS;
  const sleep = opts.sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await requestShopPage(url, opts);
    } catch (err) {
      if (attempt >= delays.length || !isTransientError(err)) throw err;
      await sleep(delays[attempt]);
    }
  }
}

async function requestShopPage(url, opts) {
  const fetchImpl = opts.fetchImpl || global.fetch;
  const timeoutMs = opts.timeoutMs ?? 12000;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      redirect: 'follow',
      signal: ctrl.signal,
      headers: {
        'user-agent': SHOP_USER_AGENT,
        accept: 'text/html,application/xhtml+xml',
      },
    });
    if (res.status === 404 || res.status === 410) return null;
    if (res.status === 403 && /^https:\/\//i.test(url)) {
      return await finishCurl(url, timeoutMs, opts.curlImpl || curlShopPage);
    }
    if (!res.ok) throw httpError(res.status);
    return await res.text();
  } catch (err) {
    if (err && err.name === 'AbortError') {
      throw new Error(`La tienda no ha respondido en ${Math.round(timeoutMs / 1000)} s`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function finishCurl(url, timeoutMs, curlImpl) {
  const result = await curlImpl(url, timeoutMs);
  if (result.status === 404 || result.status === 410) return null;
  if (result.status < 200 || result.status >= 300) throw httpError(result.status);
  return result.body;
}

module.exports = {
  SHOP_USER_AGENT,
  fetchShopPage,
  curlShopPage,
};
