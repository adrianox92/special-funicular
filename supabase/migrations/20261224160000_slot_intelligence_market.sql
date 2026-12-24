-- Slot Database Intelligence en directo: coches, marcas y tiendas (/admin/slot-intelligence).
-- Sustituye a la foto de slot_intelligence_refresh(): la página ya no lee esas tablas,
-- que se quedan como están. Aquí no se borra ni se modifica ningún dato.
--
-- Definiciones comunes:
--   dueño       usuario distinto con un coche enlazado a la ficha.
--   dueño nuevo dueño cuyo primer coche de esa ficha se añadió en [p_from, p_to).
--   pagado      price > 0 en coches sin modificar. No tiene divisa: se trata como EUR.
--   en tienda   oferta en stock, de tienda activa, confirmada en los últimos 8 días
--               (igual que la ficha pública). Los precios, solo en EUR.
--   lo buscan   búsquedas «Lo busco» activas. Se borran cuando el coche entra en el garaje.

CREATE OR REPLACE FUNCTION public.slot_intelligence_live_offers()
RETURNS TABLE (
  offer_id uuid,
  shop_id uuid,
  catalog_item_id uuid,
  price numeric,
  currency text,
  price_eur numeric
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    o.id, o.shop_id, o.catalog_item_id, o.price, o.currency,
    CASE WHEN o.currency = 'EUR' AND o.price > 0 THEN o.price END
  FROM public.catalog_shop_offers o
  INNER JOIN public.catalog_shops s ON s.id = o.shop_id AND s.active
  WHERE o.in_stock AND o.last_checked_at >= now() - interval '8 days';
$$;

-- Una fila por ficha con dueños, ofertas o búsquedas. Base de las otras funciones.
CREATE OR REPLACE FUNCTION public.slot_intelligence_cars(p_from timestamptz, p_to timestamptz)
RETURNS TABLE (
  catalog_item_id uuid,
  manufacturer_id uuid,
  brand_name text,
  reference text,
  model_name text,
  image_url text,
  discontinued boolean,
  owners integer,
  vehicles integer,
  new_owners integer,
  prev_new_owners integer,
  paid_n integer,
  paid_median numeric,
  paid_p25 numeric,
  paid_p75 numeric,
  shops integer,
  shop_min numeric,
  seekers integer,
  seek_median numeric,
  seek_max numeric,
  price_gap_pct numeric
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH owned AS (
    SELECT
      v.catalog_item_id AS item_id,
      v.user_id,
      COUNT(*) AS n,
      MIN(v.created_at) AS first_at
    FROM public.vehicles v
    WHERE v.catalog_item_id IS NOT NULL
    GROUP BY 1, 2
  ),
  owner_stats AS (
    SELECT
      item_id,
      COUNT(*)::integer AS owners,
      SUM(n)::integer AS vehicles,
      COUNT(*) FILTER (WHERE first_at >= p_from AND first_at < p_to)::integer AS new_owners,
      COUNT(*) FILTER (
        WHERE first_at >= p_from - (p_to - p_from) AND first_at < p_from
      )::integer AS prev_new_owners
    FROM owned
    GROUP BY 1
  ),
  paid AS (
    SELECT
      v.catalog_item_id AS item_id,
      COUNT(*)::integer AS n,
      percentile_cont(ARRAY[0.25, 0.5, 0.75]) WITHIN GROUP (ORDER BY v.price::double precision) AS p
    FROM public.vehicles v
    WHERE v.catalog_item_id IS NOT NULL AND v.price > 0 AND NOT COALESCE(v.modified, false)
    GROUP BY 1
  ),
  offers AS (
    SELECT
      o.catalog_item_id AS item_id,
      COUNT(DISTINCT o.shop_id)::integer AS shops,
      MIN(o.price_eur) AS shop_min
    FROM public.slot_intelligence_live_offers() o
    GROUP BY 1
  ),
  watches AS (
    SELECT
      w.catalog_item_id AS item_id,
      COUNT(*)::integer AS seekers,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY w.max_price::double precision)
        FILTER (WHERE w.currency = 'EUR') AS seek_median,
      MAX(w.max_price) FILTER (WHERE w.currency = 'EUR') AS seek_max
    FROM public.catalog_price_watches w
    GROUP BY 1
  )
  SELECT
    i.id,
    i.manufacturer_id,
    b.name,
    i.reference,
    i.model_name,
    i.image_url,
    COALESCE(i.discontinued, false),
    COALESCE(os.owners, 0),
    COALESCE(os.vehicles, 0),
    COALESCE(os.new_owners, 0),
    COALESCE(os.prev_new_owners, 0),
    COALESCE(p.n, 0),
    round(p.p[2]::numeric, 2),
    round(p.p[1]::numeric, 2),
    round(p.p[3]::numeric, 2),
    COALESCE(o.shops, 0),
    o.shop_min,
    COALESCE(w.seekers, 0),
    round(w.seek_median::numeric, 2),
    w.seek_max,
    -- Con uno o dos precios la mediana no dice nada: no se compara.
    CASE
      WHEN p.n >= 3 AND o.shop_min IS NOT NULL
      THEN round(100 * (o.shop_min - p.p[2]::numeric) / p.p[2]::numeric, 1)
    END
  FROM public.slot_catalog_items i
  INNER JOIN public.slot_catalog_brands b ON b.id = i.manufacturer_id
  LEFT JOIN owner_stats os ON os.item_id = i.id
  LEFT JOIN paid p ON p.item_id = i.id
  LEFT JOIN offers o ON o.item_id = i.id
  LEFT JOIN watches w ON w.item_id = i.id
  WHERE os.item_id IS NOT NULL OR o.item_id IS NOT NULL OR w.item_id IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION public.slot_intelligence_overview(p_from timestamptz, p_to timestamptz)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH cars AS MATERIALIZED (
    SELECT * FROM public.slot_intelligence_cars(p_from, p_to)
  ),
  offers AS MATERIALIZED (
    SELECT * FROM public.slot_intelligence_live_offers()
  ),
  garage AS MATERIALIZED (
    SELECT
      v.user_id,
      v.catalog_item_id,
      i.manufacturer_id,
      v.created_at,
      CASE WHEN v.price > 0 AND NOT COALESCE(v.modified, false) THEN v.price END AS paid,
      public.slot_intelligence_place_key(v.purchase_place) AS place_key,
      left(lower(regexp_replace(btrim(v.purchase_place), '[[:space:]]+', ' ', 'g')), 120) AS place_label
    FROM public.vehicles v
    LEFT JOIN public.slot_catalog_items i ON i.id = v.catalog_item_id
  ),
  catalog AS (
    SELECT manufacturer_id, COUNT(*)::integer AS items
    FROM public.slot_catalog_items
    GROUP BY 1
  ),
  watches AS (
    SELECT
      w.user_id,
      w.created_at,
      c.shops,
      w.currency = 'EUR' AND c.shop_min <= w.max_price AS affordable
    FROM public.catalog_price_watches w
    INNER JOIN cars c ON c.catalog_item_id = w.catalog_item_id
  ),
  kpis AS (
    SELECT jsonb_build_object(
      'vehicles_new', jsonb_build_object(
        'current', COUNT(*) FILTER (WHERE created_at >= p_from AND created_at < p_to),
        'previous', COUNT(*) FILTER (
          WHERE created_at >= p_from - (p_to - p_from) AND created_at < p_from)),
      'vehicles', COUNT(*),
      'users', COUNT(DISTINCT user_id),
      'paid_n', COUNT(paid),
      'paid_median', round((percentile_cont(0.5) WITHIN GROUP (ORDER BY paid::double precision))::numeric, 2),
      'paid_p25', round((percentile_cont(0.25) WITHIN GROUP (ORDER BY paid::double precision))::numeric, 2),
      'paid_p75', round((percentile_cont(0.75) WITHIN GROUP (ORDER BY paid::double precision))::numeric, 2)
    ) || (
      SELECT jsonb_build_object(
        'cars_with_owner', COUNT(*) FILTER (WHERE owners > 0),
        'cars_in_shops', COUNT(*) FILTER (WHERE shops > 0),
        'shop_median', round((percentile_cont(0.5) WITHIN GROUP (ORDER BY shop_min::double precision))::numeric, 2)
      ) FROM cars
    ) || (
      SELECT jsonb_build_object(
        'watches', COUNT(*),
        'watch_users', COUNT(DISTINCT user_id),
        'watches_new', COUNT(*) FILTER (WHERE created_at >= p_from AND created_at < p_to),
        'watches_no_shop', COUNT(*) FILTER (WHERE shops = 0),
        'watches_affordable', COUNT(*) FILTER (WHERE affordable)
      ) FROM watches
    ) || jsonb_build_object('catalog_items', (SELECT COALESCE(SUM(items), 0) FROM catalog)) AS doc
    FROM garage
    WHERE catalog_item_id IS NOT NULL
  ),
  rising AS (
    SELECT jsonb_agg(to_jsonb(r) ORDER BY r.new_owners DESC, r.new_owners - r.prev_new_owners DESC, r.owners DESC, r.reference) AS doc
    FROM (
      SELECT * FROM cars c
      WHERE c.new_owners > 0
      ORDER BY c.new_owners DESC, c.new_owners - c.prev_new_owners DESC, c.owners DESC, c.reference
      LIMIT 6
    ) r
  ),
  unmet AS (
    SELECT jsonb_agg(to_jsonb(u) ORDER BY u.seekers DESC, u.new_owners DESC, u.owners DESC, u.reference) AS doc
    FROM (
      SELECT * FROM cars c
      WHERE c.shops = 0 AND c.seekers > 0
      ORDER BY c.seekers DESC, c.new_owners DESC, c.owners DESC, c.reference
      LIMIT 6
    ) u
  ),
  rarity AS (
    SELECT jsonb_build_object(
      'none', GREATEST((SELECT COALESCE(SUM(items), 0) FROM catalog) - COUNT(*) FILTER (WHERE owners > 0), 0),
      'one', COUNT(*) FILTER (WHERE owners = 1),
      'few', COUNT(*) FILTER (WHERE owners BETWEEN 2 AND 4),
      'some', COUNT(*) FILTER (WHERE owners BETWEEN 5 AND 14),
      'many', COUNT(*) FILTER (WHERE owners >= 15)
    ) AS doc
    FROM cars
  ),
  -- Tramos de 20 €; el último recoge de 120 € en adelante.
  bands AS (
    SELECT jsonb_agg(jsonb_build_object(
      'from', b.n * 20,
      'paid', (SELECT COUNT(*) FROM garage g
               WHERE g.catalog_item_id IS NOT NULL AND g.paid >= b.n * 20 AND (b.n = 6 OR g.paid < (b.n + 1) * 20)),
      'shop', (SELECT COUNT(*) FROM cars c
               WHERE c.shop_min >= b.n * 20 AND (b.n = 6 OR c.shop_min < (b.n + 1) * 20))
    ) ORDER BY b.n) AS doc
    FROM generate_series(0, 6) AS b(n)
  ),
  brand_garage AS (
    SELECT
      manufacturer_id,
      COUNT(*) AS vehicles,
      COUNT(DISTINCT user_id) AS owners,
      COUNT(*) FILTER (WHERE created_at >= p_from AND created_at < p_to) AS vehicles_new,
      COUNT(*) FILTER (
        WHERE created_at >= p_from - (p_to - p_from) AND created_at < p_from) AS vehicles_prev,
      COUNT(paid) AS paid_n,
      round((percentile_cont(0.5) WITHIN GROUP (ORDER BY paid::double precision))::numeric, 2) AS paid_median
    FROM garage
    WHERE catalog_item_id IS NOT NULL
    GROUP BY 1
  ),
  brand_cars AS (
    SELECT
      manufacturer_id,
      COUNT(*) FILTER (WHERE owners > 0) AS cars_with_owner,
      COUNT(*) FILTER (WHERE shops > 0) AS cars_in_shops,
      SUM(seekers) AS seekers,
      round((percentile_cont(0.5) WITHIN GROUP (ORDER BY shop_min::double precision))::numeric, 2) AS shop_median
    FROM cars
    GROUP BY 1
  ),
  brands AS (
    SELECT jsonb_agg(jsonb_build_object(
      'manufacturer_id', b.id,
      'brand_name', b.name,
      'catalog_items', k.items,
      'cars_with_owner', COALESCE(bc.cars_with_owner, 0),
      'cars_in_shops', COALESCE(bc.cars_in_shops, 0),
      'seekers', COALESCE(bc.seekers, 0),
      'vehicles', COALESCE(g.vehicles, 0),
      'owners', COALESCE(g.owners, 0),
      'vehicles_new', COALESCE(g.vehicles_new, 0),
      'vehicles_prev', COALESCE(g.vehicles_prev, 0),
      'paid_n', COALESCE(g.paid_n, 0),
      'paid_median', g.paid_median,
      'shop_median', bc.shop_median
    ) ORDER BY COALESCE(g.vehicles, 0) DESC, b.name) AS doc
    FROM catalog k
    INNER JOIN public.slot_catalog_brands b ON b.id = k.manufacturer_id
    LEFT JOIN brand_garage g ON g.manufacturer_id = k.manufacturer_id
    LEFT JOIN brand_cars bc ON bc.manufacturer_id = k.manufacturer_id
  ),
  -- Cada tienda responde por su nombre y por su dominio.
  shop_keys AS (
    SELECT DISTINCT s.id AS shop_id, k.key
    FROM public.catalog_shops s
    CROSS JOIN LATERAL (VALUES
      (public.slot_intelligence_place_key(s.name)),
      (public.slot_intelligence_place_key(
        regexp_replace(regexp_replace(s.site_url, '^https?://(www\.)?', ''), '[/?#].*$', '')))
    ) AS k(key)
    WHERE s.active AND k.key IS NOT NULL
  ),
  places AS (
    SELECT
      p.place_key,
      COUNT(*) AS vehicles,
      COUNT(DISTINCT p.user_id) AS users,
      COUNT(*) FILTER (WHERE p.created_at >= p_from AND p.created_at < p_to) AS vehicles_new,
      round((percentile_cont(0.5) WITHIN GROUP (ORDER BY p.paid::double precision))::numeric, 2) AS paid_median,
      mode() WITHIN GROUP (ORDER BY p.place_label) AS label,
      (SELECT MIN(s.name) FROM shop_keys sk
       INNER JOIN public.catalog_shops s ON s.id = sk.shop_id
       WHERE sk.key = p.place_key) AS shop_name
    FROM garage p
    WHERE p.place_key IS NOT NULL
    GROUP BY p.place_key
  ),
  top_places AS (
    SELECT jsonb_agg(to_jsonb(t) - 'place_key' ORDER BY t.vehicles DESC, t.label) AS doc
    FROM (SELECT * FROM places ORDER BY vehicles DESC, label LIMIT 25) t
  ),
  clicks AS (
    SELECT
      o.shop_id,
      COUNT(*) FILTER (WHERE k.clicked_at >= p_from) AS current,
      COUNT(*) FILTER (WHERE k.clicked_at < p_from) AS previous
    FROM public.catalog_shop_offer_clicks k
    INNER JOIN public.catalog_shop_offers o ON o.id = k.offer_id
    WHERE k.clicked_at >= p_from - (p_to - p_from) AND k.clicked_at < p_to
    GROUP BY 1
  ),
  shop_offers AS (
    SELECT
      o.shop_id,
      COUNT(*) AS cars,
      COUNT(*) FILTER (WHERE c.shops = 1) AS only_here,
      COUNT(*) FILTER (WHERE c.shops > 1 AND o.price_eur IS NOT NULL) AS compared,
      COUNT(*) FILTER (WHERE c.shops > 1 AND o.price_eur = c.shop_min) AS cheapest
    FROM offers o
    INNER JOIN cars c ON c.catalog_item_id = o.catalog_item_id
    GROUP BY 1
  ),
  shops AS (
    SELECT jsonb_agg(jsonb_build_object(
      'shop_id', s.id,
      'name', s.name,
      'country_code', s.country_code,
      'cars', COALESCE(so.cars, 0),
      'only_here', COALESCE(so.only_here, 0),
      'compared', COALESCE(so.compared, 0),
      'cheapest', COALESCE(so.cheapest, 0),
      'clicks', jsonb_build_object(
        'current', COALESCE(k.current, 0), 'previous', COALESCE(k.previous, 0)),
      'vehicles_bought', COALESCE((
        SELECT SUM(p.vehicles) FROM places p
        WHERE p.place_key IN (SELECT sk.key FROM shop_keys sk WHERE sk.shop_id = s.id)), 0)
    ) ORDER BY COALESCE(k.current, 0) DESC, COALESCE(so.cars, 0) DESC, s.name) AS doc
    FROM public.catalog_shops s
    LEFT JOIN shop_offers so ON so.shop_id = s.id
    LEFT JOIN clicks k ON k.shop_id = s.id
    WHERE s.active
  )
  SELECT jsonb_build_object(
    'kpis', (SELECT doc FROM kpis),
    'rising', COALESCE((SELECT doc FROM rising), '[]'::jsonb),
    'unmet', COALESCE((SELECT doc FROM unmet), '[]'::jsonb),
    'rarity', (SELECT doc FROM rarity),
    'price_bands', (SELECT doc FROM bands),
    'brands', COALESCE((SELECT doc FROM brands), '[]'::jsonb),
    'shops', COALESCE((SELECT doc FROM shops), '[]'::jsonb),
    'places', COALESCE((SELECT doc FROM top_places), '[]'::jsonb)
  );
$$;

-- Listado de la pestaña Coches. p_search: todas las palabras, en referencia, modelo, marca o alias.
CREATE OR REPLACE FUNCTION public.slot_intelligence_car_list(
  p_from timestamptz,
  p_to timestamptz,
  p_search text DEFAULT NULL,
  p_brand uuid DEFAULT NULL,
  p_view text DEFAULT 'all',
  p_sort text DEFAULT 'owners',
  p_limit integer DEFAULT 25,
  p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH matches AS MATERIALIZED (
    SELECT
      c.*,
      -- Una sola clave numérica, siempre de mayor a menor.
      CASE p_sort
        WHEN 'new_owners' THEN c.new_owners
        WHEN 'seekers' THEN c.seekers
        WHEN 'paid' THEN c.paid_median
        WHEN 'cheaper' THEN -c.price_gap_pct
        WHEN 'dearer' THEN c.price_gap_pct
        ELSE c.owners
      END AS sort_key
    FROM public.slot_intelligence_cars(p_from, p_to) c
    WHERE (p_brand IS NULL OR c.manufacturer_id = p_brand)
      AND CASE p_view
        WHEN 'in_shops' THEN c.shops > 0
        WHEN 'no_shop' THEN c.shops = 0
        WHEN 'wanted' THEN c.seekers > 0
        WHEN 'wanted_no_shop' THEN c.seekers > 0 AND c.shops = 0
        WHEN 'popular' THEN c.owners >= 5
        ELSE true
      END
      AND NOT EXISTS (
        SELECT 1
        FROM regexp_split_to_table(lower(btrim(COALESCE(p_search, ''))), '\s+') AS word
        WHERE strpos(lower(concat_ws(' ', c.reference, c.model_name, c.brand_name)), word) = 0
          AND NOT EXISTS (
            SELECT 1 FROM public.slot_catalog_item_aliases a
            WHERE a.catalog_item_id = c.catalog_item_id
              AND strpos(lower(a.alias_reference), word) > 0
          )
      )
  )
  SELECT jsonb_build_object(
    'total', (SELECT COUNT(*) FROM matches),
    'rows', COALESCE((
      SELECT jsonb_agg(to_jsonb(r) - 'sort_key'
        ORDER BY r.sort_key DESC NULLS LAST, r.owners DESC, r.reference, r.catalog_item_id)
      FROM (
        SELECT * FROM matches
        ORDER BY sort_key DESC NULLS LAST, owners DESC, reference, catalog_item_id
        LIMIT LEAST(GREATEST(p_limit, 1), 100) OFFSET GREATEST(p_offset, 0)
      ) r
    ), '[]'::jsonb)
  );
$$;

-- Lo que añade el detalle a la fila del listado. NULL si la ficha no existe.
CREATE OR REPLACE FUNCTION public.slot_intelligence_car_detail(
  p_item uuid,
  p_from timestamptz,
  p_to timestamptz
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'car', to_jsonb(c),
    'clicks', (
      SELECT COUNT(*)
      FROM public.catalog_shop_offer_clicks k
      INNER JOIN public.catalog_shop_offers o ON o.id = k.offer_id
      WHERE o.catalog_item_id = p_item AND k.clicked_at >= p_from AND k.clicked_at < p_to
    ),
    'offers', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'offer_id', l.offer_id,
        'shop_name', s.name,
        'price', l.price,
        'currency', l.currency,
        'short_code', o.short_code
      ) ORDER BY l.price_eur NULLS LAST, s.name)
      FROM public.slot_intelligence_live_offers() l
      INNER JOIN public.catalog_shop_offers o ON o.id = l.offer_id
      INNER JOIN public.catalog_shops s ON s.id = l.shop_id
      WHERE l.catalog_item_id = p_item
    ), '[]'::jsonb),
    'months', (
      SELECT jsonb_agg(jsonb_build_object(
        'date', to_char(m.month, 'YYYY-MM-DD'),
        'new_owners', (
          SELECT COUNT(*)
          FROM (
            SELECT MIN(v.created_at) AS first_at
            FROM public.vehicles v
            WHERE v.catalog_item_id = p_item
            GROUP BY v.user_id
          ) f
          WHERE date_trunc('month', f.first_at AT TIME ZONE 'Europe/Madrid') = m.month
        )
      ) ORDER BY m.month)
      FROM generate_series(
        date_trunc('month', p_to AT TIME ZONE 'Europe/Madrid') - interval '11 months',
        date_trunc('month', p_to AT TIME ZONE 'Europe/Madrid'),
        interval '1 month'
      ) AS m(month)
    )
  )
  FROM public.slot_intelligence_cars(p_from, p_to) c
  WHERE c.catalog_item_id = p_item;
$$;

REVOKE ALL ON FUNCTION public.slot_intelligence_live_offers() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.slot_intelligence_cars(timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.slot_intelligence_overview(timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.slot_intelligence_car_list(timestamptz, timestamptz, text, uuid, text, text, integer, integer)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.slot_intelligence_car_detail(uuid, timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.slot_intelligence_live_offers() TO service_role;
GRANT EXECUTE ON FUNCTION public.slot_intelligence_cars(timestamptz, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.slot_intelligence_overview(timestamptz, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.slot_intelligence_car_list(timestamptz, timestamptz, text, uuid, text, text, integer, integer)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.slot_intelligence_car_detail(uuid, timestamptz, timestamptz) TO service_role;

-- PostgREST tiene que ver las funciones nuevas sin esperar.
NOTIFY pgrst, 'reload schema';
