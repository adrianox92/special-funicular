-- Snapshot diario de cobertura de especificaciones técnicas del catálogo.
-- Recuentos agregados por marca y campo. brand_id nulo = todo el catálogo.
-- Sin políticas RLS: solo service_role (la API admin usa getServiceClient).

CREATE TABLE public.catalog_spec_coverage_snapshots (
  snapshot_date date        NOT NULL,
  brand_id      uuid        NULL,
  brand_name    text        NULL,
  field_key     text        NOT NULL,
  total_cards   integer     NOT NULL CHECK (total_cards >= 0),
  filled_cards  integer     NOT NULL CHECK (filled_cards >= 0 AND filled_cards <= total_cards),
  captured_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT catalog_spec_coverage_snapshots_field_key_chk
    CHECK (field_key ~ '^(spec_[a-z0-9_]+|key_any|key_all)$')
);

-- El global (brand_id nulo) no puede duplicarse el mismo día.
CREATE UNIQUE INDEX catalog_spec_cov_snap_uq
  ON public.catalog_spec_coverage_snapshots (
    snapshot_date,
    coalesce(brand_id, '00000000-0000-0000-0000-000000000000'::uuid),
    field_key
  );

CREATE INDEX catalog_spec_cov_snap_lookup
  ON public.catalog_spec_coverage_snapshots (field_key, brand_id, snapshot_date DESC);

ALTER TABLE public.catalog_spec_coverage_snapshots ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.catalog_spec_coverage_snapshots FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.catalog_spec_coverage_snapshots TO service_role;

-- Sustituye las filas del día. Repetir la captura no duplica.
-- p_fields y p_key_fields llegan desde Node (catalogSpecCoverageFields.js).
CREATE OR REPLACE FUNCTION public.catalog_spec_coverage_capture(
  p_fields text[],
  p_key_fields text[],
  p_date date DEFAULT (now() AT TIME ZONE 'Europe/Madrid')::date
) RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_field text;
  v_cols text[] := ARRAY[]::text[];
  v_keys text[] := ARRAY[]::text[];
  v_rows integer := 0;
BEGIN
  IF p_date IS NULL THEN
    RAISE EXCEPTION 'p_date nulo';
  END IF;
  IF p_fields IS NULL OR cardinality(p_fields) = 0 THEN
    RAISE EXCEPTION 'p_fields vacío';
  END IF;

  FOREACH v_field IN ARRAY p_fields LOOP
    IF v_field IS NULL OR v_field !~ '^spec_[a-z0-9_]+$' THEN
      RAISE EXCEPTION 'campo no permitido: %', coalesce(v_field, '');
    END IF;
    IF v_field = ANY (v_cols) THEN
      CONTINUE;
    END IF;
    IF NOT EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'slot_catalog_items'
        AND column_name = v_field
    ) THEN
      RAISE EXCEPTION 'columna inexistente: %', v_field;
    END IF;
    v_cols := array_append(v_cols, v_field);
  END LOOP;

  IF p_key_fields IS NULL OR cardinality(p_key_fields) = 0 THEN
    RAISE EXCEPTION 'p_key_fields vacío';
  END IF;

  FOREACH v_field IN ARRAY p_key_fields LOOP
    IF NOT (v_field = ANY (v_cols)) THEN
      RAISE EXCEPTION 'campo clave no incluido: %', v_field;
    END IF;
    IF NOT (v_field = ANY (v_keys)) THEN
      v_keys := array_append(v_keys, v_field);
    END IF;
  END LOOP;

  DELETE FROM public.catalog_spec_coverage_snapshots
  WHERE snapshot_date = p_date;

  WITH items AS (
    SELECT
      i.manufacturer_id AS brand_id,
      b.name AS brand_name,
      to_jsonb(i) AS doc
    FROM public.slot_catalog_items i
    LEFT JOIN public.slot_catalog_brands b ON b.id = i.manufacturer_id
  ),
  field_cells AS (
    SELECT
      i.brand_id,
      i.brand_name,
      f.field_key,
      (nullif(btrim(i.doc ->> f.field_key), '') IS NOT NULL) AS filled
    FROM items i
    CROSS JOIN unnest(v_cols) AS f(field_key)
  ),
  field_brand AS (
    SELECT
      brand_id,
      max(brand_name) AS brand_name,
      field_key,
      count(*)::integer AS total_cards,
      count(*) FILTER (WHERE filled)::integer AS filled_cards
    FROM field_cells
    WHERE brand_id IS NOT NULL
    GROUP BY brand_id, field_key
  ),
  field_global AS (
    SELECT
      NULL::uuid AS brand_id,
      NULL::text AS brand_name,
      field_key,
      count(*)::integer AS total_cards,
      count(*) FILTER (WHERE filled)::integer AS filled_cards
    FROM field_cells
    GROUP BY field_key
    UNION ALL
    SELECT
      NULL::uuid,
      NULL::text,
      f.field_key,
      0,
      0
    FROM unnest(v_cols) AS f(field_key)
    WHERE NOT EXISTS (SELECT 1 FROM items)
  ),
  key_items AS (
    SELECT
      i.brand_id,
      i.brand_name,
      (
        SELECT count(*)::integer
        FROM unnest(v_keys) AS k(field_key)
        WHERE nullif(btrim(i.doc ->> k.field_key), '') IS NOT NULL
      ) AS key_filled
    FROM items i
  ),
  key_brand AS (
    SELECT
      brand_id,
      max(brand_name) AS brand_name,
      count(*)::integer AS total_cards,
      count(*) FILTER (WHERE key_filled >= 1)::integer AS any_filled,
      count(*) FILTER (WHERE key_filled = cardinality(v_keys))::integer AS all_filled
    FROM key_items
    WHERE brand_id IS NOT NULL
    GROUP BY brand_id
  ),
  key_global AS (
    SELECT
      count(*)::integer AS total_cards,
      count(*) FILTER (WHERE key_filled >= 1)::integer AS any_filled,
      count(*) FILTER (WHERE key_filled = cardinality(v_keys))::integer AS all_filled
    FROM key_items
  ),
  all_rows AS (
    SELECT brand_id, brand_name, field_key, total_cards, filled_cards FROM field_brand
    UNION ALL
    SELECT brand_id, brand_name, field_key, total_cards, filled_cards FROM field_global
    UNION ALL
    SELECT brand_id, brand_name, 'key_any'::text, total_cards, any_filled FROM key_brand
    UNION ALL
    SELECT brand_id, brand_name, 'key_all'::text, total_cards, all_filled FROM key_brand
    UNION ALL
    SELECT NULL::uuid, NULL::text, 'key_any'::text, total_cards, any_filled FROM key_global
    UNION ALL
    SELECT NULL::uuid, NULL::text, 'key_all'::text, total_cards, all_filled FROM key_global
  )
  INSERT INTO public.catalog_spec_coverage_snapshots (
    snapshot_date, brand_id, brand_name, field_key, total_cards, filled_cards, captured_at
  )
  SELECT p_date, brand_id, brand_name, field_key, total_cards, filled_cards, now()
  FROM all_rows;

  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows;
END;
$$;

REVOKE ALL ON FUNCTION public.catalog_spec_coverage_capture(text[], text[], date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.catalog_spec_coverage_capture(text[], text[], date) TO service_role;

-- Serie diaria de la cobertura media de los campos clave (una fila por día y ámbito).
-- Evita paginar miles de celdas en la API. field_count permite descartar días incompletos.
CREATE OR REPLACE FUNCTION public.catalog_spec_coverage_key_trend(
  p_key_fields text[],
  p_from date,
  p_to date
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_field text;
BEGIN
  IF p_from IS NULL OR p_to IS NULL OR p_from > p_to THEN
    RAISE EXCEPTION 'rango de fechas inválido';
  END IF;
  IF p_key_fields IS NULL OR cardinality(p_key_fields) = 0 THEN
    RAISE EXCEPTION 'p_key_fields vacío';
  END IF;
  FOREACH v_field IN ARRAY p_key_fields LOOP
    IF v_field IS NULL OR v_field !~ '^spec_[a-z0-9_]+$' THEN
      RAISE EXCEPTION 'campo no permitido: %', coalesce(v_field, '');
    END IF;
  END LOOP;

  RETURN (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'snapshot_date', snapshot_date,
      'brand_id', brand_id,
      'brand_name', brand_name,
      'filled_cells', filled_cells,
      'total_cards', total_cards,
      'field_count', field_count
    ) ORDER BY snapshot_date), '[]'::jsonb)
    FROM (
      SELECT
        snapshot_date,
        brand_id,
        max(brand_name) AS brand_name,
        sum(filled_cards)::integer AS filled_cells,
        max(total_cards)::integer AS total_cards,
        count(*)::integer AS field_count
      FROM public.catalog_spec_coverage_snapshots
      WHERE field_key = ANY (p_key_fields)
        AND snapshot_date >= p_from
        AND snapshot_date <= p_to
      GROUP BY snapshot_date, brand_id
    ) s
  );
END;
$$;

REVOKE ALL ON FUNCTION public.catalog_spec_coverage_key_trend(text[], date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.catalog_spec_coverage_key_trend(text[], date, date) TO service_role;
