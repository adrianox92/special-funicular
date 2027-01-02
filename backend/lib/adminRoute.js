'use strict';

const { assertLicenseAdmin } = require('./licenseAdminAuth');
const { getServiceClient } = require('./supabaseClients');

/** Ruta solo para LICENSE_ADMIN_EMAILS. `handler` recibe el cliente con service role. */
function adminRoute(handler) {
  return async (req, res) => {
    if (!assertLicenseAdmin(req, res)) return;
    const admin = getServiceClient();
    if (!admin) {
      res.status(503).json({ error: 'Servicio no disponible: falta SUPABASE_SERVICE_ROLE_KEY en el servidor.' });
      return;
    }
    try {
      await handler(admin, req, res);
    } catch (e) {
      if (!e.status) console.error('[admin]', req.originalUrl, e);
      res.status(e.status || 500).json({ error: e.message || 'Error interno' });
    }
  };
}

module.exports = adminRoute;
