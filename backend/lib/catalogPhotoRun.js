'use strict';

/**
 * Recorre en segundo plano las fichas de una vista y pregunta algo sobre la foto de cada una.
 * Lo usan el color por foto y la revisión de fotos.
 */

const { openaiConfigured } = require('./openaiResponses');
const {
  CATALOG_IMAGES_BUCKET,
  catalogStoragePathFromPublicUrl,
  withThumbSuffix,
} = require('./catalogImageStorage');
const { PROVIDER_R2, getR2Object, providerForUrl } = require('./imageObjectStorage');
const { processVehicleImageBuffer } = require('./processVehicleImageBuffer');

const PAGE_SIZE = 200;
const CONCURRENCY = 4;
const MAX_ERRORS_IN_A_ROW = 15;
const IMAGE_EDGE_PX = 512;
const countOnly = { count: 'exact', head: true };

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

/** 42P01 (Postgres) y PGRST205 (PostgREST): la migración aún no está aplicada. */
function isMissingTable(error) {
  return ['42P01', 'PGRST205'].includes(error?.code);
}

/** Lanza el error de una consulta de Supabase; si falta la tabla, dice qué migración aplicar. */
function createQuery(migration) {
  const toHttpError = (error) => (isMissingTable(error)
    ? httpError(503, `Falta aplicar la migración ${migration} en Supabase`)
    : httpError(500, error.message || 'Error de base de datos'));
  const query = async (builder) => {
    const result = await builder;
    if (result.error) throw toHttpError(result.error);
    return result;
  };
  return { query, toHttpError, count: async (builder) => (await query(builder)).count || 0 };
}

function requireOpenai(configured = openaiConfigured) {
  if (!configured()) throw httpError(503, 'Falta OPENAI_API_KEY en el servidor');
}

async function readObject(sb, provider, path) {
  if (provider === PROVIDER_R2) return getR2Object(CATALOG_IMAGES_BUCKET, path);
  const { data, error } = await sb.storage.from(CATALOG_IMAGES_BUCKET).download(path);
  if (error || !data) return null;
  return { buffer: Buffer.from(await data.arrayBuffer()), contentType: data.type };
}

/** La miniatura basta y pesa poco; sin ella, el original reducido. Una foto externa va por su URL. */
async function imageForModel(sb, imageUrl) {
  const path = catalogStoragePathFromPublicUrl(imageUrl);
  if (!path) return imageUrl;
  const provider = providerForUrl(imageUrl);
  let image = await readObject(sb, provider, withThumbSuffix(path));
  if (!image) {
    const original = await readObject(sb, provider, path);
    if (!original) throw new Error('No se encuentra la foto');
    image = await processVehicleImageBuffer(original.buffer, original.contentType, { maxEdgePx: IMAGE_EDGE_PX });
  }
  return `data:${image.contentType};base64,${image.buffer.toString('base64')}`;
}

/** Reparte `items` entre varias tareas. `work` devuelve false para no seguir. */
async function inParallel(items, work) {
  let next = 0;
  let go = true;
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (go && next < items.length) {
      const item = items[next];
      next += 1;
      if ((await work(item)) === false) go = false;
    }
  }));
  return go;
}

/**
 * @param {object} options
 * @param {string} options.view vista con las fichas pendientes (id, reference, image_url…)
 * @param {string} options.label prefijo del log
 * @param {object} options.counters contadores a cero, por nombre
 * @param {ReturnType<typeof createQuery>} options.db
 * @param {() => boolean} [options.configured]
 * @param {(sb: object, item: object) => Promise<string|null>} options.work guarda el resultado de una
 *   ficha y devuelve el contador que sube, o null si ya no había que guardarlo
 */
function createPhotoRun({ view, label, counters, db, configured = openaiConfigured, work }) {
  const idle = () => ({
    running: false, total: 0, done: 0, ...counters, errors: 0, error: null, finishedAt: null,
  });
  let state = idle();
  let stopRequested = false;
  const countPending = (sb) => db.count(sb.from(view).select('id', countOnly));

  async function processAll(sb) {
    let errorsInARow = 0;
    const processItem = async (item) => {
      if (stopRequested) return false;
      try {
        const counter = await work(sb, item);
        if (counter) state[counter] += 1;
        errorsInARow = 0;
      } catch (e) {
        state.errors += 1;
        errorsInARow += 1;
        console.warn(`[${label}]`, item.reference, e.message);
        if (e.fatal || e.status || errorsInARow >= MAX_ERRORS_IN_A_ROW) {
          state.error = e.message;
          return false;
        }
      } finally {
        state.done += 1;
      }
      return true;
    };

    // Se avanza por id: una ficha que falla sigue pendiente, pero no se repite en esta pasada.
    for (let after = null; ;) {
      let page = sb.from(view).select('*').order('id', { ascending: true }).limit(PAGE_SIZE);
      if (after) page = page.gt('id', after);
      const { data } = await db.query(page);
      if (!data.length || !(await inParallel(data, processItem))) return;
      after = data[data.length - 1].id;
    }
  }

  return {
    countPending,
    status: () => state,
    stop: () => { stopRequested = true; },

    /**
     * Empieza en segundo plano. `finished` se cumple al terminar y nunca falla.
     * @returns {Promise<{ started: boolean, finished?: Promise<object> }>}
     */
    async start(sb) {
      requireOpenai(configured);
      if (state.running) return { started: false };
      state = { ...idle(), running: true };
      stopRequested = false;
      try {
        state.total = await countPending(sb);
      } catch (e) {
        state = idle();
        throw e;
      }
      const finished = processAll(sb)
        .catch((e) => { state.error = e.message; })
        .then(() => {
          state.running = false;
          state.finishedAt = new Date().toISOString();
          console.log(`[${label}] done`, state);
          return state;
        });
      return { started: true, finished };
    },

    /** Analiza unas cuantas fichas pendientes al azar con `analyse`, sin guardar nada. */
    async preview(sb, analyse, size = 12) {
      requireOpenai(configured);
      const total = await countPending(sb);
      const offset = Math.floor(Math.random() * Math.max(1, total - size + 1));
      const { data } = await db.query(
        sb.from(view).select('*').order('id', { ascending: true }).range(offset, offset + size - 1),
      );
      const results = new Map();
      await inParallel(data, async (item) => {
        try {
          results.set(item.id, await analyse(sb, item));
        } catch (e) {
          if (e.fatal) throw httpError(502, e.message);
          results.set(item.id, { error: e.message });
        }
      });
      return data.map((item) => ({ ...item, ...results.get(item.id) }));
    },
  };
}

module.exports = {
  countOnly, createPhotoRun, createQuery, httpError, imageForModel, inParallel, isMissingTable, requireOpenai,
};
