const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const sharp = require('sharp');
require('dotenv').config({ path: require('path').resolve(__dirname, '.env') });

const { registerAdapter } = require('./lib/shopAdapters');
const { catalogShopAdapters } = require('./lib/shopAdapters/catalogShops');
for (const shopAdapter of catalogShopAdapters) registerAdapter(shopAdapter);

// Limitar concurrencia de Sharp a 1 hilo para evitar picos de RAM en subidas paralelas.
// Desactivar la caché interna de tiles para liberar buffers en cuanto terminan.
sharp.cache(false);
sharp.concurrency(1);

// En Render (512 MB) el heap de V8 ronda los 80 MB; lo que hace crecer el RSS es memoria nativa
// (libvips/sharp, buffers, fragmentación de glibc). Variables recomendadas en Render:
//   NODE_OPTIONS=--max-old-space-size=256   (tope de heap; 400 no limita nada con un heap de ~80 MB)
//   MALLOC_ARENA_MAX=2                      (glibc crea un arena por hilo y no devuelve la memoria al SO)
//   MALLOC_TRIM_THRESHOLD_=131072           (devuelve al SO la memoria libre antes)
if (process.env.NODE_ENV === 'production' && (!process.env.NODE_OPTIONS || !process.env.MALLOC_ARENA_MAX)) {
  console.warn(
    '[MEM] Faltan NODE_OPTIONS y/o MALLOC_ARENA_MAX. Recomendado en Render: ' +
    'NODE_OPTIONS=--max-old-space-size=256, MALLOC_ARENA_MAX=2 y MALLOC_TRIM_THRESHOLD_=131072.',
  );
}

const { getTelegramBotTokenFromEnv, isTelegramBotConfigured } = require('./lib/telegramEnv');

if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
  console.warn(
    '[WARN] SUPABASE_SERVICE_ROLE_KEY no está definida. Las operaciones de API keys y admin fallarán en tiempo de ejecución.',
  );
}

const _tgTokenLen = getTelegramBotTokenFromEnv().length;
if (isTelegramBotConfigured()) {
  console.log(`[CONFIG] Telegram: activo (token en env, ${_tgTokenLen} caracteres).`);
} else {
  console.warn(
    '[CONFIG] Telegram: desactivado — process.env no tiene TELEGRAM_BOT_TOKEN (ni TELEGRAM_TOKEN). En Render: añade la clave al Web Service de la API (no al Static Site del frontend), redeploy; evita comillas en el valor.',
  );
}

const swaggerUi = require('swagger-ui-express');
const swaggerJSDoc = require('swagger-jsdoc');
const { isPartnerDocsPath } = require('./lib/partnerOpenApi');
const {
  publicSignupLimiter,
  publicCatalogReadLimiter,
  publicClubIcsFeedLimiter,
  publicRefereeLimiter,
  authSoftLimiter,
  contactLimiter,
  syncApiKeyLimiter,
  smartraceIngestLimiter,
  mcpReadLimiter,
  mcpOauthLimiter,
} = require('./middleware/rateLimits');
const { getServiceClient } = require('./lib/supabaseClients');
const { closeStaleSessionsForAllUsers } = require('./lib/smartraceIngest');

const { createRouteTracker, createMemoryReporter } = require('./lib/memoryMonitor');
const memoryRouteTracker = createRouteTracker();

const app = express();
app.use(memoryRouteTracker.middleware);

// Render (y otros reverse proxies) envían X-Forwarded-For; sin esto express-rate-limit
// lanza ERR_ERL_UNEXPECTED_X_FORWARDED_FOR y req.ip no refleja al cliente real.
if (process.env.NODE_ENV === 'production') {
  app.set('trust proxy', 1);
}

// Swagger UI: inline init + allow slotdatabase.es (P3) to fetch the YAML.
// Default Helmet stays on every other route.
app.use((req, res, next) => {
  if (isPartnerDocsPath(req.path)) {
    return helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })(req, res, next);
  }
  if (process.env.NODE_ENV === 'production') {
    return helmet()(req, res, next);
  }
  return helmet({ contentSecurityPolicy: false })(req, res, next);
});

// Configuración de CORS
const allowedOrigins = [
  'http://localhost:3000',
  'http://localhost:5173',
  'https://special-funicular-bmy5.vercel.app',
  'https://special-funicular-bmy5-4tra1w9ef-adrians-projects-63dd797c.vercel.app',
  'https://slotdatabase.es',
  'https://www.slotdatabase.es',
];

function isAllowedOrigin(origin) {
  if (!origin) return true;
  if (allowedOrigins.includes(origin)) return true;
  if (process.env.FRONTEND_URL && process.env.FRONTEND_URL === origin) return true;
  return false;
}

// Rutas de sincronización (X-API-Key, solo GET/POST) — no necesitan PATCH ni DELETE.
const corsSyncOptions = {
  origin: true,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-API-Key', 'X-Admin-Key', 'Idempotency-Key'],
  exposedHeaders: ['Retry-After', 'RateLimit-Limit', 'RateLimit-Remaining', 'RateLimit-Reset', 'Idempotent-Replayed'],
  preflightContinue: false,
  optionsSuccessStatus: 204,
};

// Rutas autenticadas con JWT: todos los métodos incluyendo PATCH/PUT/DELETE.
const corsOptions = {
  origin: function (origin, callback) {
    if (isAllowedOrigin(origin)) return callback(null, true);
    if (process.env.NODE_ENV !== 'production') console.log('Origen bloqueado por CORS:', origin);
    callback(new Error('No permitido por CORS'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-API-Key'],
  preflightContinue: false,
  optionsSuccessStatus: 204,
};

function pickCorsOptions(path) {
  // /api/license-account/* comparte prefijo con /api/license pero es JWT + PATCH → corsOptions.
  if (path.startsWith('/api/license-account')) return corsOptions;
  if (path.startsWith('/api/lap-timer/license')) return corsSyncOptions;
  if (path.startsWith('/api/lap-timer/promo')) return corsSyncOptions;
  if (
    path.startsWith('/mcp') ||
    path.startsWith('/oauth') ||
    path.startsWith('/.well-known') ||
    path.startsWith('/api/oauth') ||
    path.startsWith('/api/docs') ||
    path.startsWith('/api/sync') ||
    path === '/api/auth/api-key' ||
    path.startsWith('/api/license')
  ) return corsSyncOptions;
  return corsOptions;
}

// Aplicar CORS a todas las peticiones. Para preflights OPTIONS responde directamente
// antes de llegar a cualquier middleware de auth (que de lo contrario los bloquearía).
const CORS_BLOCK_LOG_TTL_MS = 10 * 60 * 1000;
const CORS_BLOCK_LOG_MAX_KEYS = 200;
const corsBlockLogged = new Map();

/** Una línea por origen/método/ruta cada 10 min, en vez de un stack por petición. */
function logCorsBlocked(req) {
  const origin = req.headers.origin || '(sin origin)';
  const key = `${origin}|${req.method}|${req.path}`;
  const now = Date.now();
  const last = corsBlockLogged.get(key);
  if (last && now - last < CORS_BLOCK_LOG_TTL_MS) return;
  if (corsBlockLogged.size >= CORS_BLOCK_LOG_MAX_KEYS) corsBlockLogged.clear();
  corsBlockLogged.set(key, now);
  console.warn(`[CORS] bloqueado origin=${origin} ${req.method} ${req.path} ua="${String(req.headers['user-agent'] || '').slice(0, 80)}"`);
}

app.use((req, res, next) => {
  // CORS termina el preflight sin llamar al callback. Registrar el resultado antes de delegar.
  if (
    req.method === 'OPTIONS' &&
    (req.path === '/api/sync/smartrace' || req.path.startsWith('/api/sync/smartrace/')) &&
    String(process.env.SMARTRACE_LOG || '').toLowerCase() !== 'off'
  ) {
    res.once('finish', () => {
      console.log('[smartrace:ingest]', JSON.stringify({
        method: 'OPTIONS',
        status: res.statusCode,
        origin: req.headers.origin || null,
        acrh: req.headers['access-control-request-headers'] || null,
      }));
    });
  }

  const corsMiddleware = cors(pickCorsOptions(req.path));
  corsMiddleware(req, res, (err) => {
    if (err) {
      if (err.message === 'No permitido por CORS') {
        logCorsBlocked(req);
        return res.status(403).json({ error: 'Origen no permitido' });
      }
      return next(err);
    }
    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
    return next();
  });
});

if (process.env.NODE_ENV !== 'production') {
  app.use((req, res, next) => {
    console.log('CORS Headers:', {
      origin: req.headers.origin,
      method: req.method,
      path: req.path,
    });
    next();
  });
}

app.use(express.json({ limit: '1mb' }));

// Traza peticiones de baseline (entrenamiento guiado) también en producción.
app.use((req, res, next) => {
  if (req.method === 'GET' && req.path === '/api/sync/timings') {
    console.log('[access] GET /api/sync/timings', {
      vehicle_id: req.query.vehicle_id ?? null,
      circuit_id: req.query.circuit_id ?? null,
      lane: req.query.lane ?? null,
    });
  }
  next();
});

/**
 * @returns {{ ok: boolean, uptime: number, memory: object, activeHandles: number|null }}
 */
function getHealthPayload() {
  const mem = process.memoryUsage();
  const activeHandles =
    typeof process._getActiveHandles === 'function'
      ? process._getActiveHandles().length
      : null;
  return {
    ok: true,
    uptime: process.uptime(),
    memory: {
      rss: mem.rss,
      heapTotal: mem.heapTotal,
      heapUsed: mem.heapUsed,
      external: mem.external,
      arrayBuffers: mem.arrayBuffers,
    },
    activeHandles,
  };
}

app.get('/health', (_req, res) => {
  res.json(getHealthPayload());
});

// Render/y otros pueden usar "/" como health check si no está configurado en el panel.
// Sin esta ruta, GET / → 404 y el deploy puede fallar con un error genérico.
app.get('/', (_req, res) => {
  res.status(200).json({ ok: true });
});

const sitemapHandler = require('./routes/sitemap');
app.get('/sitemap.xml', sitemapHandler);
app.get('/sitemap-static.xml', sitemapHandler);
app.get('/sitemap-catalog-:chunk.xml', sitemapHandler);

// ==================== RUTAS PÚBLICAS (SIN AUTENTICACIÓN) ====================
const publicCompetitionsRoute = require('./routes/publicCompetitions');
const publicPilotRoute = require('./routes/publicPilot');
const pilotProfileRoute = require('./routes/pilotProfile');
const contactRoute = require('./routes/contact');
const publicCatalogRoute = require('./routes/publicCatalog');
const publicVehicleRoute = require('./routes/publicVehicle');
const catalogBotGate = require('./middleware/catalogBotGate');
const debugRoute = require('./routes/debug');
app.use('/api/debug', debugRoute);
app.use('/api/public-signup', publicSignupLimiter, publicCompetitionsRoute);
app.use('/api/public/pilot', publicSignupLimiter, publicPilotRoute);
// Catálogo público: bloqueo de bots (excepto Google Search). /api/catalog (JWT) no se toca.
app.use('/api/public/catalog', catalogBotGate, publicCatalogReadLimiter, publicCatalogRoute);
app.use('/api/public/vehicles', publicCatalogReadLimiter, publicVehicleRoute);
app.use('/api/public/contact', contactLimiter, contactRoute);
const { marketingConsentRoute, marketingUnsubscribeRoute } = require('./routes/marketingConsent');
app.use('/api/public/marketing-consent', publicSignupLimiter, marketingUnsubscribeRoute);
app.use('/api/public/price-watch-email', publicSignupLimiter, require('./routes/priceWatchEmail'));
const publicClubCalendarRoute = require('./routes/publicClubCalendar');
app.use('/api/public/clubs', publicClubIcsFeedLimiter, publicClubCalendarRoute);
const publicRefereeRoute = require('./routes/publicReferee');
app.use('/api/referee', publicRefereeLimiter, publicRefereeRoute);
const publicLeaguesRoute = require('./routes/publicLeagues');
app.use('/api/public-leagues', publicSignupLimiter, publicLeaguesRoute);
const partnerDocsRoute = require('./routes/partnerDocs');
app.use('/api/docs', partnerDocsRoute);

const oauthRoute = require('./routes/oauth');
const mcpRoute = require('./routes/mcp');
app.get('/.well-known/oauth-protected-resource', mcpOauthLimiter, oauthRoute.resourceMetadata);
app.get('/.well-known/oauth-protected-resource/mcp', mcpOauthLimiter, oauthRoute.resourceMetadata);
app.get('/.well-known/oauth-authorization-server', mcpOauthLimiter, oauthRoute.authorizationServerMetadata);
app.use(['/oauth', '/api/oauth'], mcpOauthLimiter, oauthRoute);
app.use('/mcp', mcpReadLimiter, mcpRoute);

// ==================== RUTAS PROTEGIDAS ====================
const vehiclesRoute = require('./routes/vehicles');
const timingsRoute = require('./routes/timings');
const dashboardRoute = require('./routes/dashboard');
const onboardingRoute = require('./routes/onboarding');
const authRoute = require('./routes/auth');
const competitionRulesRoute = require('./routes/competition-rules');
const apiKeysRoute = require('./routes/api-keys');
const syncRoute = require('./routes/sync');
const { ingestRouter: smartraceIngestRoute, accountRouter: smartraceAccountRoute } = require('./routes/smartrace');
const circuitsRoute = require('./routes/circuits');
const maintenanceRoute = require('./routes/maintenance');
const searchRoute = require('./routes/search');
const inventoryRoute = require('./routes/inventory');
const apiKeyAuth = require('./middleware/apiKeyAuth');
const authMiddleware = require('./middleware/auth');
const licenseRoute = require('./routes/license');
const licenseAccountRoute = require('./routes/licenseAccount');
const lapTimerLicenseRoute = require('./routes/lapTimerLicense');
const { revenueCatWebhookRoute } = require('./routes/lapTimerLicense');
const promoCodesRoute = require('./routes/promoCodes');
const adminPromoCodesRoute = require('./routes/adminPromoCodes');
const helpRoute = require('./routes/help');
const catalogRoute = require('./routes/catalog');
const storeListingsRoute = require('./routes/storeListings');
const goRoute = require('./routes/go');
const changelogRoute = require('./routes/changelog');
const catalogWatchesRoute = require('./routes/catalogWatches');
const notificationsRoute = require('./routes/notifications');
const adminPlatformMetricsRoute = require('./routes/adminPlatformMetrics');
const adminSlotIntelligenceRoute = require('./routes/adminSlotIntelligence');
const adminLapTimerLicensesRoute = require('./routes/adminLapTimerLicenses');
const adminCatalogSpecCoverageRoute = require('./routes/adminCatalogSpecCoverage');
const adminCatalogColorsRoute = require('./routes/adminCatalogColors');
const adminCatalogNewsRoute = require('./routes/adminCatalogNews');
const adminCatalogQualityRoute = require('./routes/adminCatalogQuality');

app.use('/api/vehicles', vehiclesRoute);
app.use('/api/timings', timingsRoute);
app.use('/api/dashboard', dashboardRoute);
app.use('/api/onboarding', onboardingRoute);
// SmartRace Data Interface: token en la ruta (sin X-API-Key). Debe ir antes de /api/sync.
app.use('/api/sync/smartrace', smartraceIngestLimiter, smartraceIngestRoute);
app.use('/api/sync', syncApiKeyLimiter, syncRoute);
app.use('/api/integrations/smartrace', smartraceAccountRoute);
app.use('/api/auth', authSoftLimiter, authRoute);
// Webhook RevenueCat: montado ANTES de /api/license + apiKeyAuth.
// Si RC apunta a /api/license/webhook (ruta habitual por error), no exige X-API-Key.
app.post('/api/lap-timer/license/webhook', ...revenueCatWebhookRoute);
app.post('/api/license/webhook', ...revenueCatWebhookRoute);
app.use('/api/license', apiKeyAuth, licenseRoute);
app.use('/api/license-account', authMiddleware, licenseAccountRoute);
app.use('/api/lap-timer/license', lapTimerLicenseRoute);
app.use('/api/lap-timer/promo', promoCodesRoute);
app.use('/api/competition-rules', competitionRulesRoute);
app.use('/api/api-keys', apiKeysRoute);
app.use('/api/circuits', circuitsRoute);
app.use('/api/maintenance', maintenanceRoute);
app.use('/api/search', searchRoute);
app.use('/api/inventory', inventoryRoute);
app.use('/api/pilot-profile', pilotProfileRoute);
app.use('/api/marketing-consent', marketingConsentRoute);
app.use('/api/help', helpRoute);
app.use('/api/catalog', catalogRoute);
app.use('/api/store-listings', storeListingsRoute);
app.use('/api/go', goRoute);
app.use('/api/changelog', changelogRoute);
app.use('/api/catalog-watches', catalogWatchesRoute);
app.use('/api/notifications', notificationsRoute);
app.use('/api/admin', authMiddleware, adminPlatformMetricsRoute);
app.use('/api/admin', authMiddleware, adminSlotIntelligenceRoute);
app.use('/api/admin', authMiddleware, adminLapTimerLicensesRoute);
app.use('/api/admin', authMiddleware, adminPromoCodesRoute);
app.use('/api/admin', authMiddleware, adminCatalogSpecCoverageRoute);
app.use('/api/admin', authMiddleware, adminCatalogColorsRoute);
app.use('/api/admin', authMiddleware, adminCatalogNewsRoute);
app.use('/api/admin', authMiddleware, adminCatalogQualityRoute);

const competitionsRoute = require('./routes/competitions');
const leaguesRoute = require('./routes/leagues');
const clubsRoute = require('./routes/clubs');
const favoritePilotsRoute = require('./routes/favoritePilots');
const cronRoute = require('./routes/cron');
app.use('/api/competitions', competitionsRoute);
app.use('/api/leagues', leaguesRoute);
app.use('/api/clubs', clubsRoute);
app.use('/api/favorite-pilots', favoritePilotsRoute);
app.use('/api/cron', cronRoute);

if (process.env.NODE_ENV !== 'production') {
  const swaggerDefinition = {
    openapi: '3.0.0',
    info: {
      title: 'Scalextric Collection API',
      version: '1.0.0',
      description: 'Documentación de la API para Scalextric Collection',
    },
    servers: [
      {
        url: 'http://localhost:5001',
        description: 'Servidor local',
      },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
        },
      },
    },
    security: [
      {
        bearerAuth: [],
      },
    ],
  };

  const options = {
    swaggerDefinition,
    apis: ['./routes/*.js'],
  };

  const swaggerSpec = swaggerJSDoc(options);
  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));
}

const PORT = process.env.PORT || 5001;
const MEMORY_LOG_DISABLED = String(process.env.MEMORY_LOG || '').toLowerCase() === 'off';

if (require.main === module) {
  app.listen(PORT, () => console.log(`Backend running on port ${PORT}`));

  if (!MEMORY_LOG_DISABLED) {
    const reportMemory = createMemoryReporter(memoryRouteTracker);
    setInterval(() => {
      const p = getHealthPayload();
      console.log('[MEM]', JSON.stringify(reportMemory(p.activeHandles, p.uptime)));
    }, 5 * 60 * 1000);
  }

  // SmartRace: cierra sesiones sin event.end tras el tiempo de inactividad.
  const smartraceSweep = setInterval(() => {
    const sb = getServiceClient();
    if (!sb) return;
    closeStaleSessionsForAllUsers(sb).catch((e) => console.warn('[smartrace] barrido falló:', e.message));
  }, 5 * 60 * 1000);
  if (smartraceSweep.unref) smartraceSweep.unref();
}

module.exports = app;
