-- SRC (Slot Racing Company), tienda oficial de su marca. El cron de ofertas la lee con el adaptador «src».
DO $$
DECLARE
  shop_ids uuid[];
BEGIN
  SELECT array_agg(id) INTO shop_ids
  FROM public.catalog_shops
  WHERE site_url ~* '^https?://(www\.)?src\.es(/|$)'
    OR name ~* '\mSRC\M|slot racing company'
    OR adapter_key = 'src';

  IF cardinality(shop_ids) > 1 THEN
    RAISE EXCEPTION 'Hay % tiendas que parecen la de SRC. Deja solo una y vuelve a ejecutar.', cardinality(shop_ids);
  ELSIF cardinality(shop_ids) = 1 THEN
    UPDATE public.catalog_shops
    SET adapter_key = 'src',
        site_url = 'https://src.es',
        active = true,
        is_brand_store = true,
        updated_at = now()
    WHERE id = shop_ids[1];
  ELSE
    INSERT INTO public.catalog_shops (name, country_code, site_url, logo_url, adapter_key, currency, is_brand_store)
    VALUES ('SRC', 'ES', 'https://src.es', 'https://src.es/cdn/shop/files/src_favicon.jpg?width=300', 'src', 'EUR', true);
  END IF;
END
$$;
