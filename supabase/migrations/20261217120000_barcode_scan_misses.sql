-- Cola silenciosa de códigos de barras escaneados o tecleados sin ficha.
-- Solo el backend con service_role escribe y lee. Sin políticas para anon/authenticated.
-- Los eventos detallados se conservan 12 meses (sin job de borrado en este cambio);
-- el agregado por código se mantiene hasta resolverlo.

CREATE TABLE IF NOT EXISTS public.barcode_scan_misses (
  normalized_ean text PRIMARY KEY,
  format text NOT NULL CHECK (format IN ('EAN_13', 'EAN_8', 'UPC_A')),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'linked_existing', 'created_new', 'ignored')),
  scan_count integer NOT NULL DEFAULT 0,
  distinct_users integer NOT NULL DEFAULT 0,
  dominant_source text
    CHECK (dominant_source IS NULL OR dominant_source IN ('camera', 'manual', 'typed')),
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  hinted_catalog_item_id uuid NULL REFERENCES public.slot_catalog_items(id) ON DELETE SET NULL,
  hint_count integer NOT NULL DEFAULT 0,
  resolved_catalog_item_id uuid NULL REFERENCES public.slot_catalog_items(id) ON DELETE SET NULL,
  resolved_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  resolved_at timestamptz NULL,
  resolution_note text NULL
    CHECK (resolution_note IS NULL OR char_length(resolution_note) <= 500)
);

COMMENT ON TABLE public.barcode_scan_misses IS
  'Un registro por GTIN-14 escaneado o tecleado sin ficha. La cola que revisa el admin.';
COMMENT ON COLUMN public.barcode_scan_misses.normalized_ean IS
  'GTIN-14: EAN-13 con un 0 delante, UPC-A con dos, EAN-8 con seis.';
COMMENT ON COLUMN public.barcode_scan_misses.dominant_source IS
  'Origen más frecuente (camera, manual, typed) entre los eventos de este código.';
COMMENT ON COLUMN public.barcode_scan_misses.hinted_catalog_item_id IS
  'Pista de ficha (fase 2). El MVP no la rellena.';

CREATE INDEX IF NOT EXISTS barcode_scan_misses_queue
  ON public.barcode_scan_misses (status, distinct_users DESC, scan_count DESC, last_seen_at DESC);

CREATE TABLE IF NOT EXISTS public.barcode_scan_miss_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  normalized_ean text NOT NULL REFERENCES public.barcode_scan_misses(normalized_ean) ON DELETE CASCADE,
  raw_code text NOT NULL CHECK (char_length(raw_code) BETWEEN 1 AND 64),
  user_id uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  source text NOT NULL CHECK (source IN ('camera', 'manual', 'typed')),
  surface text NOT NULL CHECK (surface IN ('mobile_pwa', 'mobile_web', 'desktop')),
  scan_session_id uuid NOT NULL,
  hinted_vehicle_id uuid NULL REFERENCES public.vehicles(id) ON DELETE SET NULL,
  hinted_catalog_item_id uuid NULL REFERENCES public.slot_catalog_items(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.barcode_scan_miss_events IS
  'Cada escaneo o tecleo de un código válido sin ficha. Sin imágenes, ubicación ni datos del dispositivo.';

CREATE INDEX IF NOT EXISTS barcode_scan_miss_events_code
  ON public.barcode_scan_miss_events (normalized_ean, created_at DESC);
CREATE INDEX IF NOT EXISTS barcode_scan_miss_events_session
  ON public.barcode_scan_miss_events (user_id, scan_session_id);
CREATE INDEX IF NOT EXISTS barcode_scan_miss_events_user_time
  ON public.barcode_scan_miss_events (user_id, created_at DESC);

ALTER TABLE public.barcode_scan_misses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.barcode_scan_miss_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.barcode_scan_misses FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.barcode_scan_miss_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.barcode_scan_misses TO service_role;
GRANT ALL ON TABLE public.barcode_scan_miss_events TO service_role;

-- idx_slot_catalog_items_ean ya existe. El de aliases también; se recrea solo si faltara.
CREATE INDEX IF NOT EXISTS idx_slot_catalog_item_aliases_ean
  ON public.slot_catalog_item_aliases (ean)
  WHERE ean IS NOT NULL;

-- Registro atómico del miss. Si el código está ignored, el estado no cambia.
CREATE OR REPLACE FUNCTION public.record_barcode_scan_miss(
  p_normalized_ean text,
  p_format text,
  p_raw_code text,
  p_user_id uuid,
  p_source text,
  p_surface text,
  p_scan_session_id uuid
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_distinct integer;
  v_already boolean;
BEGIN
  IF p_normalized_ean IS NULL
     OR char_length(p_normalized_ean) <> 14
     OR p_format NOT IN ('EAN_13', 'EAN_8', 'UPC_A')
     OR p_source NOT IN ('camera', 'manual', 'typed')
     OR p_surface NOT IN ('mobile_pwa', 'mobile_web', 'desktop')
     OR p_scan_session_id IS NULL
     OR p_raw_code IS NULL
     OR char_length(p_raw_code) < 1
     OR char_length(p_raw_code) > 64
  THEN
    RETURN;
  END IF;

  -- Más de 30 códigos distintos sin resultado en una hora: no registrar este.
  IF p_user_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.barcode_scan_miss_events e
      WHERE e.user_id = p_user_id
        AND e.normalized_ean = p_normalized_ean
        AND e.created_at > now() - interval '1 hour'
    ) THEN
      SELECT count(DISTINCT e.normalized_ean) INTO v_distinct
      FROM public.barcode_scan_miss_events e
      WHERE e.user_id = p_user_id
        AND e.created_at > now() - interval '1 hour';
      IF coalesce(v_distinct, 0) >= 30 THEN
        RETURN;
      END IF;
    END IF;
  END IF;

  INSERT INTO public.barcode_scan_misses (normalized_ean, format, last_seen_at)
  VALUES (p_normalized_ean, p_format, now())
  ON CONFLICT (normalized_ean) DO UPDATE
    SET last_seen_at = now();

  SELECT EXISTS (
    SELECT 1
    FROM public.barcode_scan_miss_events e
    WHERE e.normalized_ean = p_normalized_ean
      AND e.scan_session_id = p_scan_session_id
      AND e.created_at > now() - interval '30 minutes'
      AND e.user_id IS NOT DISTINCT FROM p_user_id
  ) INTO v_already;

  IF v_already THEN
    RETURN;
  END IF;

  INSERT INTO public.barcode_scan_miss_events (
    normalized_ean, raw_code, user_id, source, surface, scan_session_id
  ) VALUES (
    p_normalized_ean, p_raw_code, p_user_id, p_source, p_surface, p_scan_session_id
  );

  UPDATE public.barcode_scan_misses m
     SET scan_count = c.cnt,
         distinct_users = c.users,
         dominant_source = c.src,
         last_seen_at = now()
    FROM (
      SELECT
        count(*)::integer AS cnt,
        count(DISTINCT e.user_id)::integer AS users,
        (
          SELECT e2.source
          FROM public.barcode_scan_miss_events e2
          WHERE e2.normalized_ean = p_normalized_ean
          GROUP BY e2.source
          ORDER BY count(*) DESC, max(e2.created_at) DESC
          LIMIT 1
        ) AS src
      FROM public.barcode_scan_miss_events e
      WHERE e.normalized_ean = p_normalized_ean
    ) c
   WHERE m.normalized_ean = p_normalized_ean;
END;
$$;

REVOKE ALL ON FUNCTION public.record_barcode_scan_miss(text, text, text, uuid, text, text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_barcode_scan_miss(text, text, text, uuid, text, text, uuid)
  TO service_role;
