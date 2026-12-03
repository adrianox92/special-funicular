/**
 * Diagnóstico de memoria para Render (512 MB).
 *
 * El log [MEM] original solo mostraba rss y heapUsed. Con el heap plano (~80 MB) y el RSS
 * subiendo hasta ~480 MB, el crecimiento está fuera de V8 (buffers, libvips/sharp, sockets TLS
 * o fragmentación de glibc). Este módulo añade:
 *  - heapTotal / external / arrayBuffers para separar heap, buffers y memoria nativa;
 *  - contador de rutas atendidas en cada intervalo y pico de peticiones simultáneas,
 *    que se imprime cuando el RSS salta o está alto, para saber qué petición lo provoca.
 */

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const NUM_SEGMENT_RE = /\/\d+(?=\/|$)/g;
const MAX_ROUTE_KEYS = 100;

/** Quita ids y query para agrupar rutas: /api/vehicles/<uuid>/timings → /api/vehicles/:id/timings */
function normalizeRoute(method, path) {
  const clean = String(path || '').split('?')[0].replace(UUID_RE, ':id').replace(NUM_SEGMENT_RE, '/:n');
  return `${method} ${clean}`.slice(0, 120);
}

function createRouteTracker() {
  let counts = new Map();
  let inFlight = 0;
  let peakInFlight = 0;

  function middleware(req, res, next) {
    const key = normalizeRoute(req.method, req.originalUrl || req.url);
    if (counts.has(key) || counts.size < MAX_ROUTE_KEYS) {
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    inFlight += 1;
    if (inFlight > peakInFlight) peakInFlight = inFlight;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      inFlight -= 1;
    };
    res.on('finish', finish);
    res.on('close', finish);
    next();
  }

  /** Devuelve el resumen del intervalo y reinicia contadores. */
  function drain(limit = 8) {
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit);
    const out = { topRoutes: top, peakInFlight, inFlightNow: inFlight };
    counts = new Map();
    peakInFlight = inFlight;
    return out;
  }

  return { middleware, drain };
}

const MB = 1024 * 1024;

/**
 * @param {{ rssJumpMb?: number, rssHighMb?: number }} [opts]
 */
function createMemoryReporter(tracker, opts = {}) {
  const rssJumpBytes = (opts.rssJumpMb ?? 20) * MB;
  const rssHighBytes = (opts.rssHighMb ?? 380) * MB;
  let prevRss = null;

  return function report(activeHandles, uptime) {
    const m = process.memoryUsage();
    const traffic = tracker.drain();
    const delta = prevRss == null ? 0 : m.rss - prevRss;
    prevRss = m.rss;

    const line = {
      uptime: Math.round(uptime),
      rss: m.rss,
      heapUsed: m.heapUsed,
      heapTotal: m.heapTotal,
      external: m.external,
      arrayBuffers: m.arrayBuffers,
      nativeMb: Math.round((m.rss - m.heapTotal - m.external) / MB),
      activeHandles,
      peakInFlight: traffic.peakInFlight,
    };

    if (delta >= rssJumpBytes || m.rss >= rssHighBytes) {
      line.rssDeltaMb = Math.round(delta / MB);
      line.topRoutes = traffic.topRoutes;
    }
    return line;
  };
}

module.exports = { normalizeRoute, createRouteTracker, createMemoryReporter };
