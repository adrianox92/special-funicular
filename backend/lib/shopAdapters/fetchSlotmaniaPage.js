const { spawn } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');

const SLOTMANIA_HOST = /(^|\.)slotmania\.es$/i;
const CHALLENGE_RE = /challenge-platform|cf-turnstile|_cf_chl_opt|Just a moment|Un momento/i;
const DEFAULT_CHROME_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/** @type {{ cookie: string, userAgent: string } | null} */
let session = null;
let browserChain = Promise.resolve();

function isSlotmaniaUrl(url) {
  try {
    return SLOTMANIA_HOST.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

function isCloudflareChallenge(status, body) {
  if (Number(status) === 403) return true;
  return CHALLENGE_RE.test(String(body || ''));
}

function resetSlotmaniaSession() {
  session = null;
}

function cookieHeader(cookies) {
  return (cookies || [])
    .filter((cookie) => cookie && cookie.name)
    .map((cookie) => `${cookie.name}=${cookie.value}`)
    .join('; ');
}

function chromeCandidates() {
  const fromEnv = String(process.env.CHROME_PATH || '').trim();
  const list = [];
  if (fromEnv) list.push(fromEnv);
  if (process.platform === 'win32') {
    list.push(
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    );
  } else {
    list.push(
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/usr/bin/microsoft-edge',
    );
  }
  return list;
}

function findChrome() {
  for (const candidate of chromeCandidates()) {
    try {
      if (candidate && fs.existsSync(candidate)) return candidate;
    } catch {
      // ruta inaccesible
    }
  }
  return null;
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = address && address.port;
      server.close((err) => (err ? reject(err) : resolve(port)));
    });
    server.on('error', reject);
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function withBrowserLock(task) {
  const run = browserChain.then(task, task);
  browserChain = run.then(() => undefined, () => undefined);
  return run;
}

async function readJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`CDP HTTP ${res.status}`);
  return res.json();
}

async function waitForPage(port, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const pages = await readJson(`http://127.0.0.1:${port}/json`);
      const page = (pages || []).find((item) => item && item.type === 'page' && item.webSocketDebuggerUrl);
      if (page) return page;
    } catch {
      // Chrome todavía no escucha
    }
    await sleep(200);
  }
  throw new Error('Chrome no ha abierto la depuración');
}

function connectCdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let nextId = 0;
  const pending = new Map();
  const listeners = [];
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(String(event.data));
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message || 'CDP error'));
      else resolve(msg.result || {});
      return;
    }
    for (const listener of listeners) listener(msg);
  });
  const opened = new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', () => reject(new Error('CDP no conecta')));
  });
  return {
    opened,
    on(listener) {
      listeners.push(listener);
    },
    send(method, params = {}) {
      const id = ++nextId;
      ws.send(JSON.stringify({ id, method, params }));
      return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
    },
    close() {
      try { ws.close(); } catch { /* ya cerrado */ }
    },
  };
}

function stopChrome(child) {
  if (!child || child.killed) return;
  if (process.platform === 'win32' && child.pid) {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    return;
  }
  try { child.kill('SIGKILL'); } catch { /* ya parado */ }
}

function chromeLaunch(chromePath, args) {
  const linuxHeaded = process.platform !== 'win32' && !process.env.DISPLAY;
  if (linuxHeaded) {
    return spawn('xvfb-run', ['-a', chromePath, ...args], {
      stdio: 'ignore',
    });
  }
  return spawn(chromePath, args, {
    stdio: 'ignore',
    windowsHide: false,
  });
}

/**
 * Abre Slotmania en Chrome con ventana. El desafío gestionado de Cloudflare
 * no se resuelve en headless; después de la primera visita las cookies bastan.
 */
async function openSlotmaniaInChrome(url, timeoutMs) {
  const chromePath = findChrome();
  if (!chromePath) {
    throw new Error('Slotmania pide Chrome para pasar Cloudflare');
  }
  const port = await freePort();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'slotmania-chrome-'));
  const args = [
    `--user-data-dir=${profile}`,
    `--remote-debugging-port=${port}`,
    '--remote-debugging-address=127.0.0.1',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--window-size=1280,800',
  ];
  if (process.platform !== 'win32' || process.env.CHROME_NO_SANDBOX === '1') {
    args.push('--no-sandbox', '--disable-dev-shm-usage');
  }
  args.push(url);

  const child = chromeLaunch(chromePath, args);
  let cdp = null;
  try {
    const page = await waitForPage(port, Math.min(timeoutMs, 15000));
    cdp = connectCdp(page.webSocketDebuggerUrl);
    await cdp.opened;
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');
    await cdp.send('Page.enable');

    const deadline = Date.now() + timeoutMs;
    let html = '';
    let status = 0;
    while (Date.now() < deadline) {
      const title = (await cdp.send('Runtime.evaluate', {
        expression: 'document.title',
        returnByValue: true,
      })).result;
      const doc = (await cdp.send('Runtime.evaluate', {
        expression: 'document.documentElement ? document.documentElement.outerHTML : ""',
        returnByValue: true,
      })).result;
      html = String((doc && doc.value) || '');
      const currentTitle = String((title && title.value) || '');
      const ready = (await cdp.send('Runtime.evaluate', {
        expression: 'document.readyState === "complete" && !!(document.body && document.body.innerHTML && document.body.innerHTML.length > 1000)',
        returnByValue: true,
      })).result;
      if (
        ready && ready.value
        && html
        && !isCloudflareChallenge(200, html)
        && !CHALLENGE_RE.test(currentTitle)
      ) {
        break;
      }
      await sleep(400);
    }
    if (!html || isCloudflareChallenge(200, html) || html.length <= 8000) {
      throw new Error('Cloudflare no ha dejado leer Slotmania');
    }

    const nav = await cdp.send('Runtime.evaluate', {
      expression: 'performance.getEntriesByType("navigation")[0] && performance.getEntriesByType("navigation")[0].responseStatus',
      returnByValue: true,
    });
    status = Number(nav.result && nav.result.value) || 200;
    const ua = await cdp.send('Runtime.evaluate', {
      expression: 'navigator.userAgent',
      returnByValue: true,
    });
    const cookies = await cdp.send('Network.getCookies', { urls: ['https://slotmania.es/', url] });
    const cookie = cookieHeader(cookies.cookies);
    const userAgent = String((ua.result && ua.result.value) || DEFAULT_CHROME_UA);
    session = { cookie, userAgent };
    return { status, body: html, cookie, userAgent };
  } finally {
    if (cdp) cdp.close();
    stopChrome(child);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* perfil temporal */ }
  }
}

async function fetchWithSession(url, timeoutMs, fetchImpl) {
  if (!session || !session.cookie) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      redirect: 'follow',
      signal: ctrl.signal,
      headers: {
        'user-agent': session.userAgent || DEFAULT_CHROME_UA,
        accept: 'text/html,application/xhtml+xml',
        cookie: session.cookie,
      },
    });
    const body = await res.text();
    return { status: res.status, body };
  } finally {
    clearTimeout(timer);
  }
}

function finishStatus(status, body) {
  if (status === 404 || status === 410) return null;
  if (status < 200 || status >= 300) {
    throw new Error(`HTTP ${status}`);
  }
  if (isCloudflareChallenge(status, body)) {
    throw new Error('Cloudflare no ha dejado leer Slotmania');
  }
  return body;
}

/**
 * Lee una página de Slotmania. Cloudflare bloquea el cliente HTTP del catálogo;
 * Chrome obtiene la cookie de paso y el resto de páginas reutilizan esa sesión.
 * @param {string} url
 * @param {{ fetchImpl?: typeof fetch, timeoutMs?: number, browserImpl?: typeof openSlotmaniaInChrome }} [opts]
 * @returns {Promise<string|null>}
 */
async function fetchSlotmaniaPage(url, opts = {}) {
  const fetchImpl = opts.fetchImpl || global.fetch;
  const timeoutMs = opts.timeoutMs ?? 12000;
  const browserTimeoutMs = opts.browserTimeoutMs ?? 25000;
  const browserImpl = opts.browserImpl || ((pageUrl) => withBrowserLock(() => openSlotmaniaInChrome(pageUrl, browserTimeoutMs)));

  const cached = await fetchWithSession(url, timeoutMs, fetchImpl);
  if (cached && !isCloudflareChallenge(cached.status, cached.body) && cached.status !== 403) {
    return finishStatus(cached.status, cached.body);
  }
  if (cached) session = null;

  const opened = await browserImpl(url, browserTimeoutMs);
  if (opened && opened.cookie) {
    session = {
      cookie: opened.cookie,
      userAgent: opened.userAgent || DEFAULT_CHROME_UA,
    };
  }
  const afterBrowser = await fetchWithSession(url, timeoutMs, fetchImpl);
  if (afterBrowser && !isCloudflareChallenge(afterBrowser.status, afterBrowser.body)) {
    return finishStatus(afterBrowser.status, afterBrowser.body);
  }
  return finishStatus(opened.status, opened.body);
}

module.exports = {
  isSlotmaniaUrl,
  isCloudflareChallenge,
  fetchSlotmaniaPage,
  resetSlotmaniaSession,
  findChrome,
};
