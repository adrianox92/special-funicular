'use strict';

/**
 * Integración SmartRace (Data Interface).
 *
 * - ingestRouter  → /api/sync/smartrace/:token   (público, lo llama la app SmartRace)
 * - accountRouter → /api/integrations/smartrace   (JWT, bloque de Perfil y sesiones pendientes)
 */

const express = require('express');
const { getServiceClient, getAnonClient } = require('../lib/supabaseClients');
const authMiddleware = require('../middleware/auth');
const {
  getActiveIntegrationToken,
  issueIntegrationToken,
  revokeIntegrationToken,
  resolveIntegrationToken,
  touchIntegrationToken,
  tryDecrypt,
} = require('../lib/integrationTokens');
const { normalizeSmartRaceEvent, suggestVehiclesForCar } = require('../lib/smartraceSession');
const {
  SOURCE,
  storeSmartRaceEvent,
  processUserEvents,
  linkCarToVehicle,
  ignoreCar,
  discardSession,
  closeOpenSessionNow,
} = require('../lib/smartraceIngest');

const MAX_EVENTS_PER_REQUEST = 50;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function db() {
  return getServiceClient() || getAnonClient();
}

function isMissingTable(error) {
  return error && (error.code === '42P01' || error.code === 'PGRST205');
}

function publicSyncOrigin() {
  const raw = process.env.SMARTRACE_PUBLIC_ORIGIN || process.env.PUBLIC_SITE_ORIGIN || 'https://www.slotdatabase.es';
  return String(raw).replace(/\/+$/, '');
}

function ingestUrl(token) {
  return `${publicSyncOrigin()}/api/sync/smartrace/${token}`;
}

function sendError(res, error, fallback) {
  if (isMissingTable(error)) {
    return res.status(503).json({ error: 'La integración con SmartRace aún no está activada en el servidor (falta la migración).' });
  }
  if (error && error.status) return res.status(error.status).json({ error: error.message });
  console.error('[smartrace]', fallback, error);
  return res.status(500).json({ error: fallback });
}

/**
 * Una línea por petición de SmartRace (sin el token completo) para diagnosticar desde los logs de Render.
 * Desactivable con SMARTRACE_LOG=off.
 */
function logIngest(req, status, extra = {}) {
  if (String(process.env.SMARTRACE_LOG || '').toLowerCase() === 'off') return;
  const token = String(req.params.token || '');
  console.log('[smartrace:ingest]', JSON.stringify({
    method: req.method,
    status,
    token: token ? `${token.slice(0, 8)}…` : null,
    // Dominio por el que entró (www.slotdatabase.es vía Vercel o onrender.com directo).
    host: String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim() || null,
    origin: req.headers.origin || null,
    ct: req.headers['content-type'] || null,
    ua: String(req.headers['user-agent'] || '').slice(0, 80) || null,
    ...extra,
  }));
}

/** Procesa en segundo plano sin bloquear la respuesta a SmartRace. */
function scheduleProcessing(sb, userId) {
  setImmediate(() => {
    processUserEvents(sb, userId).catch((e) => console.warn('[smartrace] procesado falló', userId, e.message));
  });
}

// ---------------------------------------------------------------------------
// Ingesta pública
// ---------------------------------------------------------------------------

const ingestRouter = express.Router();
// SmartRace corre en un webview; si no manda Content-Type JSON, leemos el texto y lo parseamos.
ingestRouter.use(express.text({ type: () => true, limit: '512kb' }));

function parseBody(body) {
  if (body == null) return null;
  if (typeof body === 'string') {
    const s = body.trim();
    if (!s) return null;
    try {
      return JSON.parse(s);
    } catch {
      return undefined;
    }
  }
  if (typeof body === 'object' && Object.keys(body).length === 0) return null;
  return body;
}

/** GET para comprobar la URL desde el navegador. */
ingestRouter.get('/:token', async (req, res) => {
  try {
    const sb = db();
    const { error, row } = await resolveIntegrationToken(sb, req.params.token, SOURCE);
    if (error) return sendError(res, error, 'Error al validar el token');
    if (!row) {
      logIngest(req, 404, { reason: 'token' });
      return res.status(404).json({ ok: false, error: 'Token no válido o revocado' });
    }
    logIngest(req, 200);
    return res.json({ ok: true, source: SOURCE, message: 'Conexión con Slot Database lista. Configura esta URL en SmartRace → Data Interface.' });
  } catch (e) {
    return sendError(res, e, 'Error al validar el token');
  }
});

ingestRouter.post('/:token', async (req, res) => {
  try {
    const sb = db();
    const { error, row } = await resolveIntegrationToken(sb, req.params.token, SOURCE);
    if (error) return sendError(res, error, 'Error al validar el token');
    if (!row) {
      logIngest(req, 404, { reason: 'token' });
      return res.status(404).json({ ok: false, error: 'Token no válido o revocado' });
    }

    const parsed = parseBody(req.body);
    if (parsed === undefined) {
      logIngest(req, 400, { reason: 'json', sample: String(req.body).slice(0, 200) });
      return res.status(400).json({ ok: false, error: 'JSON no válido' });
    }
    if (parsed === null) {
      logIngest(req, 400, { reason: 'empty' });
      return res.status(400).json({ ok: false, error: 'Cuerpo vacío' });
    }

    const list = Array.isArray(parsed) ? parsed.slice(0, MAX_EVENTS_PER_REQUEST) : [parsed];
    let stored = 0;
    let duplicates = 0;
    let rejected = 0;
    for (const raw of list) {
      const norm = normalizeSmartRaceEvent(raw);
      if (!norm.ok) {
        rejected += 1;
        continue;
      }
      const result = await storeSmartRaceEvent(sb, row.user_id, norm.event, raw);
      if (result.error) return sendError(res, result.error, 'Error al guardar el evento');
      if (result.duplicate) duplicates += 1;
      else stored += 1;
    }
    if (stored === 0 && duplicates === 0) {
      logIngest(req, 400, { reason: 'event_type', sample: JSON.stringify(parsed).slice(0, 200) });
      return res.status(400).json({ ok: false, error: 'Evento no válido: falta event_type' });
    }

    touchIntegrationToken(sb, row).catch(() => {});
    if (stored > 0) scheduleProcessing(sb, row.user_id);
    logIngest(req, 200, { types: list.map((e) => e && e.event_type).slice(0, 5), stored, duplicates, rejected });
    return res.status(200).json({ ok: true, stored, duplicates, rejected });
  } catch (e) {
    return sendError(res, e, 'Error al recibir el evento');
  }
});

// ---------------------------------------------------------------------------
// Cuenta (JWT)
// ---------------------------------------------------------------------------

const accountRouter = express.Router();
accountRouter.use(authMiddleware);

function tokenPayload(row) {
  if (!row) return { connected: false };
  const plain = tryDecrypt(row.token_enc);
  return {
    connected: true,
    key_prefix: row.key_prefix,
    url: plain ? ingestUrl(plain) : null,
    created_at: row.created_at,
    last_used_at: row.last_used_at || null,
    last_track_name: row.last_track_name || null,
  };
}

accountRouter.get('/', async (req, res) => {
  try {
    const sb = db();
    const { error, row } = await getActiveIntegrationToken(sb, req.user.id, SOURCE);
    if (error) return sendError(res, error, 'Error al leer la integración');

    const [{ count: pendingCount }, { data: openRows }] = await Promise.all([
      sb.from('smartrace_sessions').select('id', { count: 'exact', head: true }).eq('user_id', req.user.id).eq('status', 'pending'),
      sb.from('smartrace_sessions').select('id, track_name, type, lap_count, started_at, last_event_at').eq('user_id', req.user.id).in('status', ['open', 'closing']).limit(1),
    ]);

    return res.json({
      ...tokenPayload(row),
      pending_sessions: pendingCount || 0,
      open_session: (openRows && openRows[0]) || null,
    });
  } catch (e) {
    return sendError(res, e, 'Error al leer la integración');
  }
});

/** Conectar o rotar: siempre crea un token nuevo y revoca el anterior. */
accountRouter.post('/token', async (req, res) => {
  try {
    const sb = db();
    const { error, token, row, rotated } = await issueIntegrationToken(sb, req.user.id, SOURCE);
    if (error) return sendError(res, error, 'No se pudo crear el token');
    return res.status(201).json({
      connected: true,
      rotated,
      key_prefix: row.key_prefix,
      created_at: row.created_at,
      last_used_at: null,
      url: ingestUrl(token),
    });
  } catch (e) {
    return sendError(res, e, 'No se pudo crear el token');
  }
});

accountRouter.delete('/token', async (req, res) => {
  try {
    const { error, revoked } = await revokeIntegrationToken(db(), req.user.id, SOURCE);
    if (error) return sendError(res, error, 'No se pudo revocar el token');
    return res.json({ connected: false, revoked });
  } catch (e) {
    return sendError(res, e, 'No se pudo revocar el token');
  }
});

/**
 * GET /sessions?status=pending|all&limit=
 * Sesiones recibidas con sus coches. Para coches sin vincular añade sugerencias del garaje.
 */
accountRouter.get('/sessions', async (req, res) => {
  try {
    const sb = db();
    const userId = req.user.id;
    // Cierra la sesión en curso si lleva rato inactiva antes de listar.
    await processUserEvents(sb, userId).catch((e) => console.warn('[smartrace] procesado en GET', e.message));

    const status = String(req.query.status || 'all');
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
    let q = sb
      .from('smartrace_sessions')
      .select('id, track_name, circuit_id, type, status, close_reason, lap_count, started_at, ended_at, last_event_at')
      .eq('user_id', userId)
      .neq('status', 'empty')
      .order('started_at', { ascending: false })
      .limit(limit);
    if (status === 'pending') q = q.eq('status', 'pending');
    else q = q.neq('status', 'discarded');
    const { data: sessions, error } = await q;
    if (error) return sendError(res, error, 'Error al listar sesiones');

    const ids = (sessions || []).map((s) => s.id);
    let cars = [];
    if (ids.length) {
      const { data, error: carsErr } = await sb
        .from('smartrace_session_cars')
        .select('id, session_id, controller_id, external_car_id, external_name, driver_name, laps, best_lap_ms, total_ms, lap_times, vehicle_id, vehicle_timing_id, status, error')
        .in('session_id', ids);
      if (carsErr) return sendError(res, carsErr, 'Error al listar sesiones');
      cars = data || [];
    }

    const needsGarage = cars.some((c) => c.status === 'pending' || c.status === 'error');
    const { data: vehicles } = await sb
      .from('vehicles')
      .select('id, manufacturer, model, reference')
      .eq('user_id', userId)
      .order('manufacturer', { ascending: true })
      .limit(2000);
    const vehicleList = vehicles || [];

    const carsBySession = new Map();
    for (const c of cars) {
      const out = { ...c };
      if (needsGarage && (c.status === 'pending' || c.status === 'error')) {
        out.suggestions = suggestVehiclesForCar(c, vehicleList).map((s) => s.vehicle_id);
      }
      if (!carsBySession.has(c.session_id)) carsBySession.set(c.session_id, []);
      carsBySession.get(c.session_id).push(out);
    }
    for (const list of carsBySession.values()) {
      list.sort((a, b) => (a.best_lap_ms ?? Infinity) - (b.best_lap_ms ?? Infinity));
    }

    return res.json({
      sessions: (sessions || []).map((s) => ({ ...s, cars: carsBySession.get(s.id) || [] })),
      vehicles: vehicleList,
    });
  } catch (e) {
    return sendError(res, e, 'Error al listar sesiones');
  }
});

accountRouter.post('/sessions/close-open', async (req, res) => {
  try {
    const sb = db();
    await processUserEvents(sb, req.user.id);
    const r = await closeOpenSessionNow(sb, req.user.id);
    if (r.error) return sendError(res, r.error, 'No se pudo cerrar la sesión');
    return res.json({ ok: true, status: r.status });
  } catch (e) {
    return sendError(res, e, 'No se pudo cerrar la sesión');
  }
});

accountRouter.post('/sessions/:id/discard', async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return res.status(400).json({ error: 'id no válido' });
  try {
    const r = await discardSession(db(), req.user.id, req.params.id);
    if (r.error) return sendError(res, r.error, 'No se pudo descartar la sesión');
    return res.json({ ok: true });
  } catch (e) {
    return sendError(res, e, 'No se pudo descartar la sesión');
  }
});

accountRouter.post('/cars/:id/link', async (req, res) => {
  const vehicleId = req.body && req.body.vehicle_id;
  if (!UUID_RE.test(req.params.id) || !UUID_RE.test(String(vehicleId || ''))) {
    return res.status(400).json({ error: 'vehicle_id requerido' });
  }
  try {
    const r = await linkCarToVehicle(db(), req.user.id, req.params.id, vehicleId);
    if (r.error) return sendError(res, r.error, 'No se pudo vincular el coche');
    return res.json({ ok: true, imported: r.imported });
  } catch (e) {
    return sendError(res, e, 'No se pudo vincular el coche');
  }
});

accountRouter.post('/cars/:id/ignore', async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return res.status(400).json({ error: 'id no válido' });
  try {
    const r = await ignoreCar(db(), req.user.id, req.params.id);
    if (r.error) return sendError(res, r.error, 'No se pudo descartar el coche');
    return res.json({ ok: true });
  } catch (e) {
    return sendError(res, e, 'No se pudo descartar el coche');
  }
});

accountRouter.get('/links', async (req, res) => {
  try {
    const { data, error } = await db()
      .from('external_vehicle_links')
      .select('id, external_car_id, external_name, vehicle_id, created_at, vehicles ( id, manufacturer, model )')
      .eq('user_id', req.user.id)
      .eq('source', SOURCE)
      .order('created_at', { ascending: false });
    if (error) return sendError(res, error, 'Error al listar vínculos');
    return res.json({ links: data || [] });
  } catch (e) {
    return sendError(res, e, 'Error al listar vínculos');
  }
});

accountRouter.delete('/links/:id', async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return res.status(400).json({ error: 'id no válido' });
  try {
    const { error } = await db()
      .from('external_vehicle_links')
      .delete()
      .eq('id', req.params.id)
      .eq('user_id', req.user.id);
    if (error) return sendError(res, error, 'No se pudo quitar el vínculo');
    return res.json({ ok: true });
  } catch (e) {
    return sendError(res, e, 'No se pudo quitar el vínculo');
  }
});

module.exports = { ingestRouter, accountRouter };
