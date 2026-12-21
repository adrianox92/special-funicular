/**
 * Reescribe URLs públicas de Supabase Storage a un proxy same-origin
 * (`/api/img/<bucket>/<path>`) para que Vercel/CDN cachee los bytes.
 *
 * CJS para que SSR (Node) y SPA (webpack) compartan la misma fuente.
 * La invalidación es por clave: cada subida usa un path único
 * (`catalog/<timestamp>-<rand>.webp`); un `image_url` nuevo cambia la URL cacheada.
 *
 * Las subidas nuevas viven en un bucket privado de Cloudflare R2: la BD guarda
 * `<origen del sitio>/api/img/r2/<bucket>/<path>` y el proxy lee R2 con credenciales.
 */

const ALLOWED_BUCKETS = Object.freeze(['catalog-images', 'vehicle-images', 'club-images']);
const STORAGE_PUBLIC_PREFIX = '/storage/v1/object/public/';
const PROXY_PREFIX = '/api/img/';
const R2_PROXY_SEGMENT = 'r2';
const MAX_OBJECT_PATH_LEN = 512;

function allowedBucketsSet() {
  return new Set(ALLOWED_BUCKETS);
}

function isSupabaseStorageHost(hostname) {
  const host = String(hostname || '').toLowerCase();
  return host === 'supabase.co' || host.endsWith('.supabase.co');
}

function hostFromMaybeUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  try {
    const withScheme = /^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(s) ? s : `https://${s}`;
    return new URL(withScheme).hostname.toLowerCase();
  } catch {
    return '';
  }
}

/**
 * Hosts permitidos: REACT_APP_SUPABASE_URL / SUPABASE_URL y lista extra.
 * Añade la variante `*.storage.supabase.co` del mismo project ref.
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {Set<string>}
 */
function allowedStorageHostsFromEnv(env) {
  const e = env || (typeof process !== 'undefined' ? process.env : {}) || {};
  const hosts = new Set();
  const rawParts = [e.REACT_APP_SUPABASE_URL, e.SUPABASE_URL, e.STORAGE_IMAGE_ALLOWED_HOSTS];
  for (const raw of rawParts) {
    if (!raw) continue;
    for (const part of String(raw).split(',')) {
      const host = hostFromMaybeUrl(part);
      if (!host) continue;
      hosts.add(host);
      if (host.endsWith('.supabase.co') && !host.endsWith('.storage.supabase.co')) {
        const ref = host.slice(0, -'.supabase.co'.length);
        if (ref && !ref.includes('.')) {
          hosts.add(`${ref}.storage.supabase.co`);
        }
      }
    }
  }
  return hosts;
}

function primaryStorageHost(hosts) {
  if (!hosts || hosts.size === 0) return '';
  for (const host of hosts) {
    if (host.endsWith('.supabase.co') && !host.endsWith('.storage.supabase.co')) {
      return host;
    }
  }
  return hosts.values().next().value || '';
}

function isSafeObjectPath(objectPath) {
  const p = String(objectPath || '');
  if (!p || p.length > MAX_OBJECT_PATH_LEN) return false;
  if (p.startsWith('/') || p.endsWith('/')) return false;
  if (p.includes('..') || p.includes('//') || p.includes('\\')) return false;
  return /^[A-Za-z0-9._\-/]+$/.test(p);
}

function hostIsAllowed(hostname, allowedHosts) {
  const host = String(hostname || '').toLowerCase();
  if (!host) return false;
  if (allowedHosts && allowedHosts.size > 0) return allowedHosts.has(host);
  return isSupabaseStorageHost(host);
}

/**
 * `<cualquier origen>/api/img/r2/<bucket>/<path>` → `{ bucket, objectPath }` si es válido.
 * @param {unknown} rawUrl
 * @returns {{ bucket: string, objectPath: string }|null}
 */
function parseR2ProxyUrl(rawUrl) {
  if (rawUrl == null) return null;
  const s = String(rawUrl).trim();
  if (!s) return null;
  let pathname;
  try {
    pathname = decodeURI(new URL(s, 'https://placeholder.invalid').pathname);
  } catch {
    return null;
  }
  const prefix = `${PROXY_PREFIX}${R2_PROXY_SEGMENT}/`;
  if (!pathname.startsWith(prefix)) return null;
  const rest = pathname.slice(prefix.length);
  const slash = rest.indexOf('/');
  if (slash <= 0) return null;
  const bucket = rest.slice(0, slash);
  const objectPath = rest.slice(slash + 1);
  if (!allowedBucketsSet().has(bucket) || !isSafeObjectPath(objectPath)) return null;
  return { bucket, objectPath };
}

/**
 * @param {unknown} rawUrl
 * @param {{ allowedHosts?: Set<string> }} [opts]
 * @returns {{ host: string, bucket: string, objectPath: string, sourceUrl: string }|null}
 */
function parseAllowedStorageUrl(rawUrl, opts) {
  if (rawUrl == null) return null;
  const s = String(rawUrl).trim();
  if (!s || s.startsWith('blob:') || s.startsWith('data:') || s.startsWith('/')) return null;

  let url;
  try {
    url = new URL(s);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;

  const allowedHosts = opts && opts.allowedHosts;
  if (!hostIsAllowed(url.hostname, allowedHosts)) return null;

  let pathname = url.pathname || '';
  try {
    pathname = decodeURI(pathname);
  } catch {
    return null;
  }
  if (!pathname.startsWith(STORAGE_PUBLIC_PREFIX)) return null;

  const rest = pathname.slice(STORAGE_PUBLIC_PREFIX.length);
  const slash = rest.indexOf('/');
  if (slash <= 0) return null;
  const bucket = rest.slice(0, slash);
  const objectPath = rest.slice(slash + 1);
  if (!allowedBucketsSet().has(bucket) || !isSafeObjectPath(objectPath)) return null;

  const sourceUrl = `${url.origin}${STORAGE_PUBLIC_PREFIX}${bucket}/${objectPath}`;
  return { host: url.hostname.toLowerCase(), bucket, objectPath, sourceUrl };
}

function proxyPathFor(bucket, objectPath, provider) {
  const encoded = String(objectPath)
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  const prefix = provider === 'r2' ? `${PROXY_PREFIX}${R2_PROXY_SEGMENT}/` : PROXY_PREFIX;
  return `${prefix}${bucket}/${encoded}`;
}

function isProxyEnabled(opts) {
  if (opts && Object.prototype.hasOwnProperty.call(opts, 'enabled')) {
    return Boolean(opts.enabled);
  }
  if (typeof process !== 'undefined' && process.env && process.env.NODE_ENV === 'test') {
    return true;
  }
  if (typeof window === 'undefined') return true;
  const host = window.location && window.location.hostname;
  if (host === 'localhost' || host === '127.0.0.1') return false;
  return true;
}

function originFromOpts(opts) {
  if (!opts || opts.origin == null) return '';
  return String(opts.origin).replace(/\/+$/, '');
}

function absolutizeProxyPath(path, origin) {
  if (!origin) return path;
  if (path.startsWith(PROXY_PREFIX)) return `${origin}${path}`;
  return path;
}

/**
 * @param {unknown} rawUrl
 * @param {{ origin?: string, enabled?: boolean, allowedHosts?: Set<string> }} [opts]
 * @returns {string}
 */
function cachedStorageImageUrl(rawUrl, opts) {
  if (rawUrl == null) return '';
  const s = String(rawUrl).trim();
  if (!s) return '';
  if (s.startsWith('blob:') || s.startsWith('data:')) return s;
  const origin = originFromOpts(opts);
  if (s.startsWith('/')) return absolutizeProxyPath(s, origin);
  if (!isProxyEnabled(opts)) return s;

  const r2 = parseR2ProxyUrl(s);
  if (r2) {
    const rel = proxyPathFor(r2.bucket, r2.objectPath, 'r2');
    return origin ? `${origin}${rel}` : rel;
  }

  const parsed = parseAllowedStorageUrl(s, opts);
  if (!parsed) return s;

  const rel = proxyPathFor(parsed.bucket, parsed.objectPath);
  return origin ? `${origin}${rel}` : rel;
}

const PUBLIC_MEDIA_URL_KEYS = Object.freeze(['image_url', 'manufacturer_logo_url', 'logo_url']);

function rewritePublicCatalogMediaRow(row, opts) {
  if (row == null || typeof row !== 'object' || Array.isArray(row)) return row;
  const out = { ...row };
  for (const key of PUBLIC_MEDIA_URL_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(out, key)) continue;
    if (out[key] == null || out[key] === '') continue;
    out[key] = cachedStorageImageUrl(out[key], opts);
  }
  return out;
}

/**
 * Reescribe image_url / manufacturer_logo_url / logo_url de Storage a /api/img
 * en un ítem, una lista, o un payload { items, brands, similar }.
 * @param {unknown} value
 * @param {{ origin?: string, enabled?: boolean, allowedHosts?: Set<string> }} [opts]
 */
function rewritePublicCatalogMediaUrls(value, opts) {
  if (value == null) return value;
  if (Array.isArray(value)) {
    return value.map((row) => rewritePublicCatalogMediaRow(row, opts));
  }
  if (typeof value !== 'object') return value;
  const out = rewritePublicCatalogMediaRow(value, opts);
  if (Array.isArray(out.items)) {
    out.items = out.items.map((row) => rewritePublicCatalogMediaRow(row, opts));
  }
  if (Array.isArray(out.brands)) {
    out.brands = out.brands.map((row) => rewritePublicCatalogMediaRow(row, opts));
  }
  if (Array.isArray(out.similar)) {
    out.similar = out.similar.map((row) => rewritePublicCatalogMediaRow(row, opts));
  }
  return out;
}

/**
 * Resuelve la petición del proxy a una URL de Storage permitida.
 * @param {{ pathSegments?: string[], queryUrl?: string, env?: NodeJS.ProcessEnv }} input
 */
function resolveStorageImageRequest(input) {
  const env = (input && input.env) || (typeof process !== 'undefined' ? process.env : {}) || {};
  const allowedHosts = allowedStorageHostsFromEnv(env);
  const queryUrl = input && input.queryUrl;

  if (queryUrl) {
    const parsed = parseAllowedStorageUrl(queryUrl, {
      allowedHosts: allowedHosts.size > 0 ? allowedHosts : undefined,
    });
    if (!parsed) {
      return { ok: false, status: 400, message: 'URL de imagen no permitida' };
    }
    if (allowedHosts.size > 0 && !allowedHosts.has(parsed.host)) {
      return { ok: false, status: 400, message: 'Host de Storage no permitido' };
    }
    if (allowedHosts.size === 0 && !isSupabaseStorageHost(parsed.host)) {
      return { ok: false, status: 400, message: 'Host de Storage no permitido' };
    }
    return {
      ok: true,
      sourceUrl: parsed.sourceUrl,
      bucket: parsed.bucket,
      objectPath: parsed.objectPath,
    };
  }

  const segments = ((input && input.pathSegments) || []).map((s) => String(s || '')).filter(Boolean);
  if (segments[0] === R2_PROXY_SEGMENT) {
    if (segments.length < 3) {
      return { ok: false, status: 400, message: 'Ruta de imagen inválida' };
    }
    const r2Bucket = segments[1];
    const r2ObjectPath = segments.slice(2).join('/');
    if (!allowedBucketsSet().has(r2Bucket) || !isSafeObjectPath(r2ObjectPath)) {
      return { ok: false, status: 400, message: 'Ruta de imagen no permitida' };
    }
    return { ok: true, provider: 'r2', bucket: r2Bucket, objectPath: r2ObjectPath };
  }
  if (segments.length < 2) {
    return { ok: false, status: 400, message: 'Ruta de imagen inválida' };
  }
  const bucket = segments[0];
  const objectPath = segments.slice(1).join('/');
  if (!allowedBucketsSet().has(bucket) || !isSafeObjectPath(objectPath)) {
    return { ok: false, status: 400, message: 'Ruta de imagen no permitida' };
  }

  const host = primaryStorageHost(allowedHosts);
  if (!host) {
    return { ok: false, status: 503, message: 'Origen de Storage no configurado' };
  }
  return {
    ok: true,
    sourceUrl: `https://${host}${STORAGE_PUBLIC_PREFIX}${bucket}/${objectPath}`,
    bucket,
    objectPath,
  };
}

function pathSegmentsFromReq(req) {
  const q = (req && req.query) || {};
  if (q.p) {
    const p = Array.isArray(q.p) ? q.p.join('/') : String(q.p);
    return p.split('/').filter(Boolean).map((seg) => {
      try {
        return decodeURIComponent(seg);
      } catch {
        return seg;
      }
    });
  }
  if (q.path) {
    const parts = [].concat(q.path);
    return parts.map((seg) => {
      try {
        return decodeURIComponent(String(seg));
      } catch {
        return String(seg);
      }
    }).filter(Boolean);
  }
  const rawUrl = req && req.url ? String(req.url) : '';
  const qIdx = rawUrl.indexOf('?');
  const pathname = qIdx === -1 ? rawUrl : rawUrl.slice(0, qIdx);
  if (pathname.startsWith(PROXY_PREFIX) && pathname.length > PROXY_PREFIX.length) {
    return pathname
      .slice(PROXY_PREFIX.length)
      .split('/')
      .filter(Boolean)
      .map((seg) => {
        try {
          return decodeURIComponent(seg);
        } catch {
          return seg;
        }
      });
  }
  return [];
}

module.exports = {
  __esModule: true,
  ALLOWED_BUCKETS,
  STORAGE_PUBLIC_PREFIX,
  PROXY_PREFIX,
  R2_PROXY_SEGMENT,
  parseR2ProxyUrl,
  proxyPathFor,
  allowedStorageHostsFromEnv,
  primaryStorageHost,
  isSafeObjectPath,
  isSupabaseStorageHost,
  parseAllowedStorageUrl,
  cachedStorageImageUrl,
  rewritePublicCatalogMediaUrls,
  PUBLIC_MEDIA_URL_KEYS,
  resolveStorageImageRequest,
  pathSegmentsFromReq,
};
