const express = require('express');
const { getAnonClient, getServiceClient } = require('../lib/supabaseClients');
const authMiddleware = require('../middleware/auth');
const { normalizePilotSlug, isValidPilotSlug, SLUG_MIN, SLUG_MAX } = require('../lib/pilotProfileUtils');
const {
  BIO_MAX,
  LOCATION_MAX,
  resolveSections,
  mergeSections,
  buildVehicleVisibilityMap,
  sanitizeVehicleSettings,
  cleanText,
} = require('../lib/pilotProfileVisibility');
const { loadUpcomingCompetitions } = require('../lib/pilotUpcomingCompetitions');
const { fetchVehicleImagesForVehicleIds } = require('../lib/fetchVehicleImagesForVehicleIds');
const { resolvePublicVehicleCardImage } = require('../lib/publicVehicleCardImage');

const router = express.Router();
const supabase = getAnonClient();
const supabaseAdmin = getServiceClient() || supabase;

const PROFILE_SELECT =
  'slug, enabled, display_name, bio, location, featured_vehicle_id, sections, vehicles_default_visible, vehicles_default_show_timings, hidden_competition_ids, created_at, updated_at';

function serializeProfile(row) {
  return {
    slug: row?.slug ?? null,
    enabled: Boolean(row?.enabled),
    display_name: row?.display_name ?? null,
    bio: row?.bio ?? null,
    location: row?.location ?? null,
    featured_vehicle_id: row?.featured_vehicle_id ?? null,
    sections: resolveSections(row?.sections),
    vehicles_default_visible: row?.vehicles_default_visible !== false,
    vehicles_default_show_timings: row?.vehicles_default_show_timings !== false,
    hidden_competition_ids: Array.isArray(row?.hidden_competition_ids) ? row.hidden_competition_ids : [],
    created_at: row?.created_at ?? null,
    updated_at: row?.updated_at ?? null,
  };
}

async function loadOwnVehicleIds(userId) {
  const { data, error } = await supabaseAdmin.from('vehicles').select('id').eq('user_id', userId);
  if (error) throw error;
  return (data || []).map((v) => v.id);
}

router.use(authMiddleware);

function defaultInternalSlug(userId) {
  return `u${String(userId).replace(/-/g, '')}`;
}

/**
 * GET /api/pilot-profile
 */
router.get('/', async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('pilot_public_profiles')
      .select(PROFILE_SELECT)
      .eq('user_id', req.user.id)
      .maybeSingle();

    if (error) {
      return res.status(500).json({ error: error.message });
    }

    return res.json(serializeProfile(data));
  } catch (e) {
    console.error('GET /pilot-profile:', e);
    return res.status(500).json({ error: e.message || 'Error interno' });
  }
});

/**
 * PATCH /api/pilot-profile
 * Body: { slug?, enabled?, display_name?, bio?, location?, featured_vehicle_id?, sections?,
 *         vehicles_default_visible?, vehicles_default_show_timings?, hidden_competition_ids? }
 */
router.patch('/', async (req, res) => {
  try {
    const body = req.body || {};
    const now = new Date().toISOString();

    const { data: existing, error: exErr } = await supabase
      .from('pilot_public_profiles')
      .select(PROFILE_SELECT)
      .eq('user_id', req.user.id)
      .maybeSingle();

    if (exErr) {
      return res.status(500).json({ error: exErr.message });
    }

    const extra = {};
    const bio = cleanText(body.bio, BIO_MAX);
    if (bio !== undefined) extra.bio = bio;
    const location = cleanText(body.location, LOCATION_MAX);
    if (location !== undefined) extra.location = location;
    if (body.sections !== undefined) {
      extra.sections = mergeSections(existing?.sections, body.sections);
    }
    if (body.vehicles_default_visible !== undefined) {
      extra.vehicles_default_visible = Boolean(body.vehicles_default_visible);
    }
    if (body.vehicles_default_show_timings !== undefined) {
      extra.vehicles_default_show_timings = Boolean(body.vehicles_default_show_timings);
    }
    if (body.hidden_competition_ids !== undefined) {
      const ids = Array.isArray(body.hidden_competition_ids) ? body.hidden_competition_ids : [];
      extra.hidden_competition_ids = [
        ...new Set(ids.map((x) => String(x || '').trim()).filter((x) => /^[0-9a-f-]{36}$/i.test(x))),
      ].slice(0, 200);
    }
    if (body.featured_vehicle_id !== undefined) {
      const fid = body.featured_vehicle_id ? String(body.featured_vehicle_id) : null;
      if (fid) {
        const owned = await loadOwnVehicleIds(req.user.id);
        if (!owned.includes(fid)) {
          return res.status(400).json({ error: 'El vehículo destacado no pertenece a tu garaje' });
        }
      }
      extra.featured_vehicle_id = fid;
    }

    let nextEnabled = existing?.enabled ?? false;
    if (body.enabled !== undefined) {
      nextEnabled = Boolean(body.enabled);
    }

    let nextDisplay = existing?.display_name ?? null;
    if (body.display_name !== undefined) {
      const d = body.display_name;
      nextDisplay = d === null || d === '' ? null : String(d).trim().slice(0, 120);
    }

    let nextSlug;
    if (body.slug !== undefined) {
      const raw = body.slug === null || body.slug === '' ? '' : normalizePilotSlug(body.slug);
      nextSlug = raw === '' ? null : raw;
    } else {
      nextSlug = existing?.slug ?? null;
    }

    if (nextEnabled) {
      if (!nextSlug || !isValidPilotSlug(nextSlug)) {
        return res.status(400).json({
          error: `Con el perfil público activado, indica un slug válido (${SLUG_MIN}-${SLUG_MAX} caracteres: minúsculas, números y guiones).`,
        });
      }
    }

    const slugToStore = nextEnabled && nextSlug
      ? nextSlug
      : nextSlug && isValidPilotSlug(nextSlug)
        ? nextSlug
        : existing?.slug || defaultInternalSlug(req.user.id);

    const { data: conflict } = await supabase
      .from('pilot_public_profiles')
      .select('user_id')
      .ilike('slug', slugToStore)
      .neq('user_id', req.user.id)
      .maybeSingle();

    if (conflict) {
      return res.status(409).json({ error: 'Ese slug ya está en uso' });
    }

    const row = {
      user_id: req.user.id,
      slug: slugToStore,
      enabled: nextEnabled,
      display_name: nextDisplay,
      ...extra,
      updated_at: now,
    };

    if (!existing) {
      const { data: inserted, error: insErr } = await supabase
        .from('pilot_public_profiles')
        .insert([row])
        .select(PROFILE_SELECT)
        .single();

      if (insErr) {
        if (insErr.code === '23505') {
          return res.status(409).json({ error: 'Ese slug ya está en uso' });
        }
        return res.status(500).json({ error: insErr.message });
      }
      return res.json(serializeProfile(inserted));
    }

    const { data: updated, error: updErr } = await supabase
      .from('pilot_public_profiles')
      .update({
        slug: slugToStore,
        enabled: nextEnabled,
        display_name: nextDisplay,
        ...extra,
        updated_at: now,
      })
      .eq('user_id', req.user.id)
      .select(PROFILE_SELECT)
      .single();

    if (updErr) {
      if (updErr.code === '23505') {
        return res.status(409).json({ error: 'Ese slug ya está en uso' });
      }
      return res.status(500).json({ error: updErr.message });
    }

    return res.json(serializeProfile(updated));
  } catch (e) {
    console.error('PATCH /pilot-profile:', e);
    return res.status(500).json({ error: e.message || 'Error interno' });
  }
});

/**
 * GET /api/pilot-profile/vehicles
 * Vehículos del garaje con su visibilidad en la ficha pública.
 */
router.get('/vehicles', async (req, res) => {
  try {
    const userId = req.user.id;
    const [{ data: profile, error: pErr }, { data: vehicles, error: vErr }, { data: rows, error: rErr }] =
      await Promise.all([
        supabase
          .from('pilot_public_profiles')
          .select('vehicles_default_visible, vehicles_default_show_timings, featured_vehicle_id')
          .eq('user_id', userId)
          .maybeSingle(),
        supabaseAdmin
          .from('vehicles')
          .select('id, model, manufacturer, type, catalog_item_id')
          .eq('user_id', userId)
          .order('manufacturer', { ascending: true })
          .order('model', { ascending: true }),
        supabaseAdmin
          .from('pilot_public_profile_vehicles')
          .select('vehicle_id, visible, show_timings')
          .eq('user_id', userId),
      ]);

    if (pErr) return res.status(500).json({ error: pErr.message });
    if (vErr) return res.status(500).json({ error: vErr.message });
    if (rErr) return res.status(500).json({ error: rErr.message });

    const list = vehicles || [];
    const ids = list.map((v) => v.id);
    const visibility = buildVehicleVisibilityMap(profile || {}, list, rows || []);

    const imagesByVehicle = new Map();
    const timingCount = new Map();
    if (ids.length > 0) {
      const [{ data: images }, { data: timings }] = await Promise.all([
        fetchVehicleImagesForVehicleIds(supabaseAdmin, ids),
        supabaseAdmin.from('vehicle_timings').select('vehicle_id').in('vehicle_id', ids),
      ]);
      for (const img of images || []) {
        if (!imagesByVehicle.has(img.vehicle_id)) imagesByVehicle.set(img.vehicle_id, []);
        imagesByVehicle.get(img.vehicle_id).push(img);
      }
      for (const t of timings || []) {
        timingCount.set(t.vehicle_id, (timingCount.get(t.vehicle_id) || 0) + 1);
      }
    }

    const catalogIds = [...new Set(list.map((v) => v.catalog_item_id).filter(Boolean))];
    const catalogImageById = new Map();
    if (catalogIds.length > 0) {
      const { data: catalogRows } = await supabaseAdmin
        .from('slot_catalog_items')
        .select('id, image_url')
        .in('id', catalogIds);
      for (const row of catalogRows || []) {
        const url = row.image_url != null ? String(row.image_url).trim() : '';
        if (url) catalogImageById.set(row.id, url);
      }
    }

    return res.json({
      vehicles_default_visible: profile?.vehicles_default_visible !== false,
      vehicles_default_show_timings: profile?.vehicles_default_show_timings !== false,
      featured_vehicle_id: profile?.featured_vehicle_id ?? null,
      vehicles: list.map((v) => ({
        id: v.id,
        model: v.model,
        manufacturer: v.manufacturer,
        type: v.type,
        image: resolvePublicVehicleCardImage({
          vehicleImages: imagesByVehicle.get(v.id) || [],
          catalogImageUrl: catalogImageById.get(v.catalog_item_id) || null,
        }),
        timings_count: timingCount.get(v.id) || 0,
        ...visibility.get(v.id),
      })),
    });
  } catch (e) {
    console.error('GET /pilot-profile/vehicles:', e);
    return res.status(500).json({ error: e.message || 'Error interno' });
  }
});

/**
 * PUT /api/pilot-profile/vehicles
 * Body: { vehicles: [{ vehicle_id, visible, show_timings }] }
 * Guarda los ajustes indicados (upsert). Los vehículos no enviados conservan su ajuste.
 */
router.put('/vehicles', async (req, res) => {
  try {
    const userId = req.user.id;
    const owned = new Set(await loadOwnVehicleIds(userId));
    const settings = sanitizeVehicleSettings(req.body?.vehicles, owned);
    if (settings.length === 0) {
      return res.json({ updated: 0 });
    }
    const now = new Date().toISOString();
    const { error } = await supabaseAdmin
      .from('pilot_public_profile_vehicles')
      .upsert(
        settings.map((s) => ({ ...s, user_id: userId, updated_at: now })),
        { onConflict: 'vehicle_id' },
      );
    if (error) return res.status(500).json({ error: error.message });

    // Si el destacado deja de ser visible, se quita de la cabecera.
    const hiddenIds = settings.filter((s) => !s.visible).map((s) => s.vehicle_id);
    if (hiddenIds.length > 0) {
      await supabase
        .from('pilot_public_profiles')
        .update({ featured_vehicle_id: null, updated_at: now })
        .eq('user_id', userId)
        .in('featured_vehicle_id', hiddenIds);
    }

    return res.json({ updated: settings.length });
  } catch (e) {
    console.error('PUT /pilot-profile/vehicles:', e);
    return res.status(500).json({ error: e.message || 'Error interno' });
  }
});

/**
 * GET /api/pilot-profile/competitions
 * Próximas competiciones del piloto, con la marca `hidden` si las ocultó de su ficha.
 */
router.get('/competitions', async (req, res) => {
  try {
    const userId = req.user.id;
    const { data: profile } = await supabase
      .from('pilot_public_profiles')
      .select('hidden_competition_ids')
      .eq('user_id', userId)
      .maybeSingle();
    const vehicleIds = await loadOwnVehicleIds(userId);
    const items = await loadUpcomingCompetitions(supabaseAdmin, {
      userId,
      vehicleIds,
      hiddenIds: profile?.hidden_competition_ids || [],
    });
    return res.json({ competitions: items });
  } catch (e) {
    console.error('GET /pilot-profile/competitions:', e);
    return res.status(500).json({ error: e.message || 'Error interno' });
  }
});

module.exports = router;
