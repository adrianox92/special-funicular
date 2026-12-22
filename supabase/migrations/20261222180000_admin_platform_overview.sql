-- Resumen de /admin/dashboard en una sola llamada.
-- Todo se agrega en la base de datos: la API no descarga vehículos ni tiempos para contarlos.
-- El periodo es [p_from, p_to) y se compara con el inmediatamente anterior de la misma duración.
-- Usuario activo: ha añadido un coche, guardado una sesión o creado una competición.
-- last_sign_in_at no sirve para comparar periodos: solo guarda el último acceso.

CREATE OR REPLACE FUNCTION public.admin_platform_overview(
  p_from timestamptz,
  p_to timestamptz
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  c_tz constant text := 'Europe/Madrid';
  v_prev_from timestamptz;
  v_unit text;
  v_step interval;
  v_origin timestamp;
  v_end timestamp;
  v_result jsonb;
BEGIN
  IF p_from IS NULL OR p_to IS NULL OR p_from >= p_to THEN
    RAISE EXCEPTION 'rango de fechas inválido';
  END IF;

  v_prev_from := p_from - (p_to - p_from);
  v_end := p_to AT TIME ZONE c_tz;

  IF p_to - p_from <= interval '32 days' THEN
    v_unit := 'day';
    v_step := interval '1 day';
    v_origin := date_trunc('day', p_from AT TIME ZONE c_tz);
  ELSIF p_to - p_from <= interval '184 days' THEN
    v_unit := 'week';
    v_step := interval '7 days';
    v_origin := date_trunc('day', p_from AT TIME ZONE c_tz);
  ELSE
    v_unit := 'month';
    v_step := interval '1 month';
    v_origin := date_trunc('month', p_from AT TIME ZONE c_tz);
  END IF;

  WITH sessions AS (
    SELECT
      v.user_id,
      t.created_at,
      t.recorded_from,
      COALESCE(t.timing_date::timestamptz, t.created_at) AS driven_at
    FROM public.vehicle_timings t
    INNER JOIN public.vehicles v ON v.id = t.vehicle_id
  ),
  events AS (
    SELECT u.id AS user_id, u.created_at AS at, 'user' AS kind FROM auth.users u
    UNION ALL
    SELECT v.user_id, v.created_at, 'vehicle' FROM public.vehicles v
    UNION ALL
    SELECT s.user_id, s.created_at, 'session' FROM sessions s
    UNION ALL
    SELECT c.organizer, c.created_at, 'competition' FROM public.competitions c
  ),
  recent AS (
    SELECT e.user_id, e.at, e.kind, e.at >= p_from AS is_current
    FROM events e
    WHERE e.at >= v_prev_from AND e.at < p_to
  ),
  kpi AS (
    SELECT jsonb_build_object(
      'users_new', jsonb_build_object(
        'current', COUNT(*) FILTER (WHERE kind = 'user' AND is_current),
        'previous', COUNT(*) FILTER (WHERE kind = 'user' AND NOT is_current)),
      'users_active', jsonb_build_object(
        'current', COUNT(DISTINCT user_id) FILTER (WHERE kind <> 'user' AND is_current),
        'previous', COUNT(DISTINCT user_id) FILTER (WHERE kind <> 'user' AND NOT is_current)),
      'vehicles_new', jsonb_build_object(
        'current', COUNT(*) FILTER (WHERE kind = 'vehicle' AND is_current),
        'previous', COUNT(*) FILTER (WHERE kind = 'vehicle' AND NOT is_current)),
      'sessions', jsonb_build_object(
        'current', COUNT(*) FILTER (WHERE kind = 'session' AND is_current),
        'previous', COUNT(*) FILTER (WHERE kind = 'session' AND NOT is_current)),
      'competitions_new', jsonb_build_object(
        'current', COUNT(*) FILTER (WHERE kind = 'competition' AND is_current),
        'previous', COUNT(*) FILTER (WHERE kind = 'competition' AND NOT is_current))
    ) AS doc
    FROM recent
  ),
  buckets AS (
    SELECT
      g AS starts_at,
      g + v_step AS ends_at
    FROM generate_series(v_origin, v_end, v_step) AS g
    WHERE g < v_end
  ),
  series AS (
    SELECT jsonb_agg(jsonb_build_object(
      'date', to_char(s.starts_at, 'YYYY-MM-DD'),
      'users_new', s.users_new,
      'users_active', s.users_active,
      'vehicles_new', s.vehicles_new,
      'sessions', s.sessions
    ) ORDER BY s.starts_at) AS doc
    FROM (
      SELECT
        b.starts_at,
        COUNT(*) FILTER (WHERE r.kind = 'user') AS users_new,
        COUNT(DISTINCT r.user_id) FILTER (WHERE r.kind <> 'user') AS users_active,
        COUNT(*) FILTER (WHERE r.kind = 'vehicle') AS vehicles_new,
        COUNT(*) FILTER (WHERE r.kind = 'session') AS sessions
      FROM buckets b
      LEFT JOIN recent r
        ON r.is_current
        AND (r.at AT TIME ZONE c_tz) >= b.starts_at
        AND (r.at AT TIME ZONE c_tz) < b.ends_at
      GROUP BY b.starts_at
    ) s
  ),
  session_sources AS (
    SELECT jsonb_agg(jsonb_build_object(
      'source', s.recorded_from, 'count', s.n, 'users', s.users
    ) ORDER BY s.n DESC, s.recorded_from) AS doc
    FROM (
      SELECT recorded_from, COUNT(*) AS n, COUNT(DISTINCT user_id) AS users
      FROM sessions
      WHERE created_at >= p_from AND created_at < p_to
      GROUP BY recorded_from
    ) s
  ),
  vehicle_sources AS (
    SELECT jsonb_agg(jsonb_build_object(
      'source', s.source, 'count', s.n, 'users', s.users
    ) ORDER BY s.n DESC, s.source) AS doc
    FROM (
      SELECT
        COALESCE(creation_source, 'unknown') AS source,
        COUNT(*) AS n,
        COUNT(DISTINCT user_id) AS users
      FROM public.vehicles
      WHERE created_at >= p_from AND created_at < p_to
      GROUP BY 1
    ) s
  ),
  -- Un registro por usuario con lo que ha llegado a hacer.
  user_steps AS (
    SELECT
      u.id,
      u.created_at,
      EXISTS (SELECT 1 FROM public.vehicles v WHERE v.user_id = u.id) AS has_vehicle,
      d.user_id IS NOT NULL AS has_session,
      COALESCE(d.last_driven_at >= now() - interval '30 days', false) AS has_session_30d
    FROM auth.users u
    LEFT JOIN (
      SELECT user_id, MAX(driven_at) AS last_driven_at FROM sessions GROUP BY user_id
    ) d ON d.user_id = u.id
  ),
  funnel AS (
    SELECT jsonb_build_object(
      'registered', COUNT(*),
      'with_vehicle', COUNT(*) FILTER (WHERE has_vehicle),
      'with_session', COUNT(*) FILTER (WHERE has_session),
      'with_session_30d', COUNT(*) FILTER (WHERE has_session_30d)
    ) AS doc
    FROM user_steps
  ),
  -- Mismo cálculo que el objetivo de retención, repetido al cierre de cada semana.
  retention_trend AS (
    SELECT jsonb_agg(jsonb_build_object(
      'date', to_char(r.as_of AT TIME ZONE c_tz, 'YYYY-MM-DD'),
      'registered', r.registered,
      'with_session_30d', r.drivers
    ) ORDER BY r.as_of) AS doc
    FROM (
      SELECT
        w.as_of,
        (SELECT COUNT(*) FROM auth.users u WHERE u.created_at <= w.as_of) AS registered,
        (
          SELECT COUNT(DISTINCT s.user_id)
          FROM sessions s
          WHERE s.driven_at >= w.as_of - interval '30 days' AND s.driven_at <= w.as_of
        ) AS drivers
      FROM (
        SELECT now() - make_interval(days => 7 * n) AS as_of
        FROM generate_series(0, 12) AS n
      ) w
    ) r
  ),
  cohorts AS (
    SELECT jsonb_agg(jsonb_build_object(
      'month', to_char(c.month, 'YYYY-MM'),
      'registered', c.registered,
      'with_vehicle', c.with_vehicle,
      'with_session', c.with_session,
      'with_session_30d', c.with_session_30d
    ) ORDER BY c.month DESC) AS doc
    FROM (
      SELECT
        date_trunc('month', created_at AT TIME ZONE c_tz) AS month,
        COUNT(*) AS registered,
        COUNT(*) FILTER (WHERE has_vehicle) AS with_vehicle,
        COUNT(*) FILTER (WHERE has_session) AS with_session,
        COUNT(*) FILTER (WHERE has_session_30d) AS with_session_30d
      FROM user_steps
      GROUP BY 1
      ORDER BY 1 DESC
      LIMIT 6
    ) c
  ),
  top_users AS (
    SELECT jsonb_agg(jsonb_build_object(
      'user_id', t.user_id,
      'email', t.email,
      'vehicles', t.vehicles,
      'sessions', t.sessions,
      'last_at', t.last_at
    ) ORDER BY t.vehicles + t.sessions DESC, t.last_at DESC) AS doc
    FROM (
      SELECT
        r.user_id,
        u.email::text AS email,
        COUNT(*) FILTER (WHERE r.kind = 'vehicle') AS vehicles,
        COUNT(*) FILTER (WHERE r.kind = 'session') AS sessions,
        MAX(r.at) AS last_at
      FROM recent r
      INNER JOIN auth.users u ON u.id = r.user_id
      WHERE r.is_current AND r.kind IN ('vehicle', 'session')
      GROUP BY r.user_id, u.email
      ORDER BY COUNT(*) DESC, MAX(r.at) DESC
      LIMIT 20
    ) t
  ),
  save_errors AS (
    SELECT jsonb_agg(jsonb_build_object(
      'route', e.route,
      'status', e.status,
      'message', e.error_message,
      'count', e.n,
      'users', e.users,
      'last_at', e.last_at
    ) ORDER BY e.n DESC, e.last_at DESC) AS doc
    FROM (
      SELECT
        route, status, error_message,
        COUNT(*) AS n, COUNT(DISTINCT user_id) AS users, MAX(created_at) AS last_at
      FROM public.vehicle_save_errors
      WHERE created_at >= p_from AND created_at < p_to
      GROUP BY route, status, error_message
      ORDER BY COUNT(*) DESC, MAX(created_at) DESC
      LIMIT 10
    ) e
  )
  SELECT jsonb_build_object(
    'bucket', v_unit,
    'kpis', (SELECT doc FROM kpi),
    'totals', jsonb_build_object(
      'users', (SELECT COUNT(*) FROM auth.users),
      'vehicles', (SELECT COUNT(*) FROM public.vehicles),
      'sessions', (SELECT COUNT(*) FROM sessions),
      'competitions', (SELECT COUNT(*) FROM public.competitions)
    ),
    'series', COALESCE((SELECT doc FROM series), '[]'::jsonb),
    'session_sources', COALESCE((SELECT doc FROM session_sources), '[]'::jsonb),
    'vehicle_sources', COALESCE((SELECT doc FROM vehicle_sources), '[]'::jsonb),
    'funnel', (SELECT doc FROM funnel),
    'retention_trend', COALESCE((SELECT doc FROM retention_trend), '[]'::jsonb),
    'cohorts', COALESCE((SELECT doc FROM cohorts), '[]'::jsonb),
    'top_users', COALESCE((SELECT doc FROM top_users), '[]'::jsonb),
    'pending', jsonb_build_object(
      'catalog_changes',
        (SELECT COUNT(*) FROM public.slot_catalog_change_requests WHERE status = 'pending'),
      'catalog_inserts',
        (SELECT COUNT(*) FROM public.slot_catalog_insert_requests WHERE status = 'pending'),
      'barcode_misses',
        (SELECT COUNT(*) FROM public.barcode_scan_misses WHERE status = 'pending'),
      'vehicles_unlinked',
        (SELECT COUNT(*) FROM public.vehicles WHERE catalog_item_id IS NULL)
    ),
    'save_errors_total',
      (SELECT COUNT(*) FROM public.vehicle_save_errors
       WHERE created_at >= p_from AND created_at < p_to),
    'save_errors', COALESCE((SELECT doc FROM save_errors), '[]'::jsonb)
  ) INTO v_result;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_platform_overview(timestamptz, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_platform_overview(timestamptz, timestamptz) TO service_role;
