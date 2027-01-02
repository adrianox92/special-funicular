-- Unir dos fichas repetidas del catálogo en una, sin perder lo que cuelga de ellas.

-- Ficha que se quitó -> ficha que la sustituye. Su enlace público lleva a la nueva.
CREATE TABLE IF NOT EXISTS public.slot_catalog_merges (
  dropped_id uuid PRIMARY KEY,
  kept_id uuid NOT NULL REFERENCES public.slot_catalog_items(id) ON DELETE CASCADE,
  -- Cómo eran las dos fichas antes de unirlas, por si hay que consultarlo.
  dropped_item jsonb NOT NULL,
  kept_item jsonb NOT NULL,
  merged_by uuid,
  merged_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.slot_catalog_merges IS
  'Fichas repetidas que se unieron a otra. Solo lee y escribe el backend.';

CREATE INDEX IF NOT EXISTS idx_slot_catalog_merges_kept ON public.slot_catalog_merges (kept_id);

ALTER TABLE public.slot_catalog_merges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.slot_catalog_merges FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.slot_catalog_merges TO service_role;

-- Los triggers de «Lo busco» no dejan cambiar de ficha una búsqueda ni un aviso, y borran la
-- búsqueda cuando el coche entra en el garaje. Durante una unión no deben actuar.
CREATE OR REPLACE FUNCTION public.catalog_merge_running()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT COALESCE(current_setting('slotdb.catalog_merge', true), '') = 'on';
$$;

DROP TRIGGER IF EXISTS catalog_price_watches_guard ON public.catalog_price_watches;
DROP TRIGGER IF EXISTS catalog_price_watches_guard_insert ON public.catalog_price_watches;
CREATE TRIGGER catalog_price_watches_guard_insert
  BEFORE INSERT ON public.catalog_price_watches
  FOR EACH ROW
  EXECUTE FUNCTION public.tg_catalog_price_watches_guard();
CREATE TRIGGER catalog_price_watches_guard
  BEFORE UPDATE ON public.catalog_price_watches
  FOR EACH ROW
  WHEN (NOT public.catalog_merge_running())
  EXECUTE FUNCTION public.tg_catalog_price_watches_guard();

DROP TRIGGER IF EXISTS catalog_price_watch_notices_guard ON public.catalog_price_watch_notices;
CREATE TRIGGER catalog_price_watch_notices_guard
  BEFORE UPDATE ON public.catalog_price_watch_notices
  FOR EACH ROW
  WHEN (NOT public.catalog_merge_running())
  EXECUTE FUNCTION public.tg_catalog_price_watch_notices_guard();

DROP TRIGGER IF EXISTS vehicles_clear_catalog_price_watch ON public.vehicles;
CREATE TRIGGER vehicles_clear_catalog_price_watch
  AFTER INSERT OR UPDATE OF catalog_item_id ON public.vehicles
  FOR EACH ROW
  WHEN (NOT public.catalog_merge_running())
  EXECUTE FUNCTION public.tg_clear_catalog_price_watch_on_vehicle();

-- p_take: columnas cuyo valor se toma de la ficha que se quita. En el resto manda la que se
-- queda, y sus huecos se rellenan con la otra. Todo ocurre en una transacción: o entero o nada.
-- Devuelve la foto que ya no usa ninguna de las dos, para borrarla del almacenamiento.
CREATE OR REPLACE FUNCTION public.merge_slot_catalog_items(
  p_keep uuid,
  p_drop uuid,
  p_take text[] DEFAULT '{}',
  p_user uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_keep public.slot_catalog_items;
  v_drop public.slot_catalog_items;
  v_keep_json jsonb;
  v_drop_json jsonb;
  v_patch jsonb := '{}'::jsonb;
  v_columns text[];
  v_column text;
  v_brand text;
  v_alias public.slot_catalog_item_aliases;
  v_aliases public.slot_catalog_item_aliases[];
  v_vehicles integer;
  v_ref record;
  v_left boolean;
BEGIN
  IF p_keep IS NULL OR p_drop IS NULL OR p_keep = p_drop THEN
    RAISE EXCEPTION 'Hacen falta dos fichas distintas' USING ERRCODE = 'P0001';
  END IF;

  PERFORM 1 FROM public.slot_catalog_items WHERE id IN (p_keep, p_drop) ORDER BY id FOR UPDATE;
  SELECT * INTO v_keep FROM public.slot_catalog_items WHERE id = p_keep;
  SELECT * INTO v_drop FROM public.slot_catalog_items WHERE id = p_drop;
  IF v_keep.id IS NULL OR v_drop.id IS NULL THEN
    RAISE EXCEPTION 'Una de las dos fichas ya no existe' USING ERRCODE = 'P0002';
  END IF;

  -- Un usuario solo puede tener una propuesta pendiente por ficha.
  IF EXISTS (
    SELECT 1
    FROM public.slot_catalog_change_requests a
    JOIN public.slot_catalog_change_requests b ON b.submitted_by = a.submitted_by
    WHERE a.catalog_item_id = p_keep AND a.status = 'pending'
      AND b.catalog_item_id = p_drop AND b.status = 'pending'
  ) THEN
    RAISE EXCEPTION 'Un usuario tiene una propuesta pendiente en cada ficha. Revísalas antes de unirlas.'
      USING ERRCODE = 'P0001';
  END IF;

  PERFORM set_config('slotdb.catalog_merge', 'on', true);

  -- ---------- Lo que cuelga de la ficha ----------
  UPDATE public.vehicles SET catalog_item_id = p_keep WHERE catalog_item_id = p_drop;
  GET DIAGNOSTICS v_vehicles = ROW_COUNT;

  UPDATE public.store_listings SET catalog_item_id = p_keep WHERE catalog_item_id = p_drop;
  UPDATE public.slot_catalog_change_requests SET catalog_item_id = p_keep WHERE catalog_item_id = p_drop;
  UPDATE public.slot_catalog_insert_requests SET created_catalog_item_id = p_keep WHERE created_catalog_item_id = p_drop;
  UPDATE public.barcode_scan_misses SET hinted_catalog_item_id = p_keep WHERE hinted_catalog_item_id = p_drop;
  UPDATE public.barcode_scan_misses SET resolved_catalog_item_id = p_keep WHERE resolved_catalog_item_id = p_drop;
  UPDATE public.barcode_scan_miss_events SET hinted_catalog_item_id = p_keep WHERE hinted_catalog_item_id = p_drop;
  UPDATE public.slot_catalog_news SET similar_item_id = p_keep WHERE similar_item_id = p_drop;
  UPDATE public.slot_catalog_news SET catalog_item_id = p_keep WHERE catalog_item_id = p_drop;
  UPDATE public.slot_catalog_merges SET kept_id = p_keep WHERE kept_id = p_drop;

  -- Si alguien valoró las dos, se queda la valoración de la ficha que sigue.
  UPDATE public.slot_catalog_ratings r SET catalog_item_id = p_keep
  WHERE r.catalog_item_id = p_drop
    AND NOT EXISTS (
      SELECT 1 FROM public.slot_catalog_ratings k WHERE k.catalog_item_id = p_keep AND k.user_id = r.user_id
    );

  -- Búsquedas: con dos del mismo usuario y moneda, vale el precio máximo más alto.
  UPDATE public.catalog_price_watches k
  SET max_price = GREATEST(k.max_price, d.max_price), updated_at = now()
  FROM public.catalog_price_watches d
  WHERE k.catalog_item_id = p_keep AND d.catalog_item_id = p_drop
    AND d.user_id = k.user_id AND d.currency = k.currency;
  UPDATE public.catalog_price_watch_notices n SET watch_id = k.id
  FROM public.catalog_price_watches d
  JOIN public.catalog_price_watches k ON k.user_id = d.user_id AND k.catalog_item_id = p_keep
  WHERE d.catalog_item_id = p_drop AND n.watch_id = d.id;
  DELETE FROM public.catalog_price_watches d
  USING public.catalog_price_watches k
  WHERE d.catalog_item_id = p_drop AND k.catalog_item_id = p_keep AND k.user_id = d.user_id;
  UPDATE public.catalog_price_watches SET catalog_item_id = p_keep WHERE catalog_item_id = p_drop;

  -- Ofertas: una por tienda. Sobra la agotada; si empatan, la de la ficha que se quita.
  FOR v_ref IN
    SELECT
      CASE WHEN d.in_stock AND NOT k.in_stock THEN d.id ELSE k.id END AS winner,
      CASE WHEN d.in_stock AND NOT k.in_stock THEN k.id ELSE d.id END AS loser
    FROM public.catalog_shop_offers d
    JOIN public.catalog_shop_offers k ON k.shop_id = d.shop_id AND k.catalog_item_id = p_keep
    WHERE d.catalog_item_id = p_drop
  LOOP
    UPDATE public.catalog_shop_offer_clicks SET offer_id = v_ref.winner WHERE offer_id = v_ref.loser;
    UPDATE public.catalog_price_watch_notices n
    SET offer_id = o.id, short_code = o.short_code
    FROM public.catalog_shop_offers o
    WHERE o.id = v_ref.winner AND n.offer_id = v_ref.loser;
    DELETE FROM public.catalog_shop_offers WHERE id = v_ref.loser;
  END LOOP;
  UPDATE public.catalog_shop_offers SET catalog_item_id = p_keep WHERE catalog_item_id = p_drop;
  UPDATE public.catalog_price_watch_notices SET catalog_item_id = p_keep WHERE catalog_item_id = p_drop;

  -- Avisos de repetida con una tercera ficha: pasan a la que se queda.
  INSERT INTO public.slot_catalog_issues (catalog_item_id, kind, issue_key, detail, other_item_id, dismissed)
  SELECT
    p_keep, 'duplicate',
    LEAST(p_keep::text COLLATE "C", x.third::text) || '/' || GREATEST(p_keep::text COLLATE "C", x.third::text),
    x.detail, x.third, x.dismissed
  FROM (
    SELECT CASE WHEN i.catalog_item_id = p_drop THEN i.other_item_id ELSE i.catalog_item_id END AS third,
      i.detail, i.dismissed
    FROM public.slot_catalog_issues i
    WHERE i.kind = 'duplicate' AND p_drop IN (i.catalog_item_id, i.other_item_id)
  ) x
  WHERE x.third <> p_keep
    AND NOT EXISTS (
      SELECT 1 FROM public.slot_catalog_issues e
      WHERE e.kind = 'duplicate'
        AND ((e.catalog_item_id = p_keep AND e.other_item_id = x.third)
          OR (e.catalog_item_id = x.third AND e.other_item_id = p_keep))
    );

  -- ---------- Datos de la ficha ----------
  v_keep_json := to_jsonb(v_keep);
  v_drop_json := to_jsonb(v_drop);
  -- Sale de la tabla, así que una columna nueva también se conserva al unir.
  SELECT array_agg(a.attname::text) INTO v_columns
  FROM pg_attribute a
  WHERE a.attrelid = 'public.slot_catalog_items'::regclass AND a.attnum > 0 AND NOT a.attisdropped
    AND a.attname NOT IN (
      'id', 'reference', 'manufacturer_id', 'created_at', 'updated_at',
      -- Van con el modelo y con la edición limitada.
      'car_make', 'car_model', 'car_identity_source', 'limited_edition_total'
    );
  IF NOT COALESCE(p_take, '{}') <@ v_columns THEN
    RAISE EXCEPTION 'Dato desconocido' USING ERRCODE = 'P0001';
  END IF;
  FOREACH v_column IN ARRAY v_columns LOOP
    IF v_column = ANY (p_take) OR NULLIF(btrim(v_keep_json ->> v_column), '') IS NULL THEN
      IF NULLIF(btrim(v_drop_json ->> v_column), '') IS NOT NULL THEN
        v_patch := v_patch || jsonb_build_object(v_column, v_drop_json -> v_column);
      END IF;
    END IF;
  END LOOP;
  IF v_patch ? 'model_name' OR v_keep.car_make IS NULL THEN
    v_patch := v_patch || jsonb_build_object('car_make', v_drop.car_make,
      'car_model', v_drop.car_model, 'car_identity_source', v_drop.car_identity_source);
  END IF;
  IF v_patch ? 'limited_edition' OR (v_keep.limited_edition AND v_drop.limited_edition AND v_keep.limited_edition_total IS NULL) THEN
    v_patch := v_patch || jsonb_build_object('limited_edition_total', v_drop.limited_edition_total);
  END IF;

  -- El autor de la foto va con la foto (tabla de una migración aparte).
  IF v_patch ? 'image_url' THEN
    DELETE FROM public.slot_catalog_issues WHERE catalog_item_id = p_keep AND kind = 'photo';
    IF to_regclass('public.slot_catalog_image_credits') IS NOT NULL THEN
      EXECUTE 'DELETE FROM public.slot_catalog_image_credits WHERE catalog_item_id = $1' USING p_keep;
      EXECUTE 'UPDATE public.slot_catalog_image_credits SET catalog_item_id = $1 WHERE catalog_item_id = $2'
        USING p_keep, p_drop;
    END IF;
  END IF;

  -- ---------- Referencias alternativas ----------
  SELECT b.name INTO v_brand FROM public.slot_catalog_brands b
  WHERE b.id = v_drop.manufacturer_id AND b.id <> v_keep.manufacturer_id;
  SELECT array_agg(a) INTO v_aliases FROM public.slot_catalog_item_aliases a WHERE a.catalog_item_id = p_drop;
  DELETE FROM public.slot_catalog_item_aliases WHERE catalog_item_id = p_drop;

  INSERT INTO public.slot_catalog_merges (dropped_id, kept_id, dropped_item, kept_item, merged_by)
  VALUES (p_drop, p_keep, v_drop_json || jsonb_build_object('aliases', to_jsonb(v_aliases)), v_keep_json, p_user);

  -- Las filas que siguen en la ficha vieja se borrarían con ella. Solo pueden quedar las que
  -- se recalculan solas; si una tabla nueva apunta al catálogo, mejor parar que perder datos.
  FOR v_ref IN
    SELECT c.conrelid::regclass AS tbl, a.attname AS col
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
    WHERE c.contype = 'f' AND c.confrelid = 'public.slot_catalog_items'::regclass
      AND c.conrelid::regclass::text NOT IN (
        'slot_catalog_ratings', 'slot_catalog_issues', 'slot_catalog_photo_checks',
        'slot_catalog_color_scans', 'slot_catalog_image_credits', 'slot_intelligence_items'
      )
  LOOP
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %s WHERE %I = $1)', v_ref.tbl, v_ref.col) INTO v_left USING p_drop;
    IF v_left THEN
      RAISE EXCEPTION 'Quedan datos de la ficha en %: no se ha unido nada', v_ref.tbl USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  DELETE FROM public.slot_catalog_items WHERE id = p_drop;

  SELECT string_agg(format('%1$I = r.%1$I', key), ', ') INTO v_column FROM jsonb_object_keys(v_patch) AS key;
  EXECUTE format(
    'UPDATE public.slot_catalog_items i SET updated_at = now() %s
     FROM jsonb_populate_record(NULL::public.slot_catalog_items, $1) r WHERE i.id = $2',
    COALESCE(', ' || v_column, '')
  ) USING v_patch, p_keep;

  -- La referencia de la ficha que se quita, con el código de barras que no se ha quedado.
  v_alias := NULL;
  v_alias.alias_reference := v_drop.reference;
  v_alias.alias_type := 'market';
  v_alias.brand_label := left(v_brand, 80);
  SELECT CASE WHEN v_patch ? 'ean' THEN v_keep.ean ELSE v_drop.ean END INTO v_alias.ean;
  IF v_alias.ean IS NOT DISTINCT FROM COALESCE(v_patch ->> 'ean', v_keep.ean) THEN v_alias.ean := NULL; END IF;
  v_aliases := array_prepend(v_alias, COALESCE(v_aliases, '{}'));
  FOREACH v_alias IN ARRAY v_aliases LOOP
    -- Ya la tiene esta ficha: solo se completa su código de barras.
    UPDATE public.slot_catalog_item_aliases
    SET ean = COALESCE(ean, v_alias.ean)
    WHERE catalog_item_id = p_keep AND lower(alias_reference) = lower(btrim(v_alias.alias_reference));
    CONTINUE WHEN FOUND;
    BEGIN
      INSERT INTO public.slot_catalog_item_aliases
        (catalog_item_id, manufacturer_id, alias_reference, alias_type, market, brand_label, ean, source, source_url)
      VALUES (p_keep, v_keep.manufacturer_id, v_alias.alias_reference, v_alias.alias_type, v_alias.market,
        COALESCE(v_alias.brand_label, left(v_brand, 80)), v_alias.ean, v_alias.source, v_alias.source_url);
    EXCEPTION WHEN unique_violation THEN
      -- Es la referencia de la propia ficha, o la de otra de su marca.
      NULL;
    END;
  END LOOP;

  PERFORM set_config('slotdb.catalog_merge', '', true);
  RETURN jsonb_build_object(
    'vehicles', v_vehicles,
    'unused_image_url', NULLIF(
      CASE WHEN v_patch ? 'image_url' THEN v_keep.image_url ELSE v_drop.image_url END,
      COALESCE(v_patch ->> 'image_url', v_keep.image_url)
    )
  );
END;
$$;

COMMENT ON FUNCTION public.merge_slot_catalog_items(uuid, uuid, text[], uuid) IS
  'Une p_drop a p_keep y borra p_drop. Solo la llama el backend, desde Catálogo slot > Revisión.';

REVOKE ALL ON FUNCTION public.merge_slot_catalog_items(uuid, uuid, text[], uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.merge_slot_catalog_items(uuid, uuid, text[], uuid) TO service_role;
-- La usan triggers que se disparan con usuarios normales.
GRANT EXECUTE ON FUNCTION public.catalog_merge_running() TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';
