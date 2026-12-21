const express = require('express');
const { getServiceOrAnonClient } = require('../lib/supabaseClients');
const authMiddleware = require('../middleware/auth');

const router = express.Router();
const supabase = getServiceOrAnonClient();

router.use(authMiddleware);

/**
 * @swagger
 * /api/onboarding/status:
 *   get:
 *     summary: Estado del checklist de onboarding (vehículo, modificación, circuito, tiempo)
 *     tags: [Onboarding]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Flags derivados de datos del usuario
 */
router.get('/status', async (req, res) => {
  try {
    const userId = req.user.id;

    const [vehicleResult, circuitResult, timingResult, modificationResult] = await Promise.all([
      supabase
        .from('vehicles')
        .select('id')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(1),
      supabase
        .from('circuits')
        .select('id')
        .eq('user_id', userId)
        .is('club_id', null)
        .limit(1),
      supabase
        .from('vehicle_timings')
        .select(
          `
          id,
          vehicles!inner (
            id,
            user_id
          )
        `,
        )
        .eq('vehicles.user_id', userId)
        .limit(1),
      supabase
        .from('components')
        .select(
          `
          id,
          technical_specs!inner (
            id,
            is_modification,
            vehicles!inner (
              id,
              user_id
            )
          )
        `,
        )
        .eq('technical_specs.is_modification', true)
        .eq('technical_specs.vehicles.user_id', userId)
        .limit(1),
    ]);

    if (vehicleResult.error) throw vehicleResult.error;
    if (circuitResult.error) throw circuitResult.error;
    if (timingResult.error) throw timingResult.error;

    const hasVehicle = (vehicleResult.data?.length ?? 0) > 0;
    const hasCircuit = (circuitResult.data?.length ?? 0) > 0;
    const hasTiming = (timingResult.data?.length ?? 0) > 0;
    // La modificación es un paso secundario: si la consulta falla no rompemos el checklist.
    if (modificationResult.error) {
      console.warn('onboarding/status: no se pudo comprobar modificaciones:', modificationResult.error.message);
    }
    const hasModification = !modificationResult.error && (modificationResult.data?.length ?? 0) > 0;
    const latestVehicleId = vehicleResult.data?.[0]?.id ?? null;
    // `completed` mantiene el significado histórico (vehículo + circuito + tiempo);
    // `allCompleted` incluye además la primera modificación.
    const completed = hasVehicle && hasCircuit && hasTiming;
    const allCompleted = completed && hasModification;

    res.json({
      hasVehicle,
      hasModification,
      hasCircuit,
      hasTiming,
      completed,
      allCompleted,
      latestVehicleId,
    });
  } catch (error) {
    console.error('Error en GET /onboarding/status:', error);
    res.status(500).json({ error: 'Error al obtener estado de onboarding' });
  }
});

module.exports = router;
