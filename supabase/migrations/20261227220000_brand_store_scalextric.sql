-- Tienda oficial de una marca: la ficha pública del catálogo lo indica junto a su nombre.
ALTER TABLE public.catalog_shops
  ADD COLUMN IF NOT EXISTS is_brand_store boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.catalog_shops.is_brand_store IS
  'Tienda oficial del fabricante, que solo vende su marca. Se indica en la ficha pública.';

-- La tienda de Scalextric ya existe, pero su clave no tenía lector en el backend y el cron la saltaba.
DO $$
DECLARE
  shop_ids uuid[];
BEGIN
  SELECT array_agg(id) INTO shop_ids
  FROM public.catalog_shops
  WHERE site_url ~* '^https?://(www\.)?scalextric\.es(/|$)'
    OR name ILIKE '%scalextric%'
    OR adapter_key = 'scalextric';

  IF cardinality(shop_ids) > 1 THEN
    RAISE EXCEPTION 'Hay % tiendas que parecen la de Scalextric. Deja solo una y vuelve a ejecutar.', cardinality(shop_ids);
  ELSIF cardinality(shop_ids) = 1 THEN
    UPDATE public.catalog_shops
    SET adapter_key = 'scalextric',
        site_url = 'https://scalextric.es',
        active = true,
        is_brand_store = true,
        updated_at = now()
    WHERE id = shop_ids[1];
  ELSE
    INSERT INTO public.catalog_shops (name, country_code, site_url, logo_url, adapter_key, currency, is_brand_store)
    VALUES ('Scalextric', 'ES', 'https://scalextric.es', 'https://scalextric.es/img/logo-17422107831.svg', 'scalextric', 'EUR', true);
  END IF;
END
$$;

NOTIFY pgrst, 'reload schema';
