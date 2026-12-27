-- Avant Slot, tienda oficial de su marca. El cron de ofertas la lee con el adaptador «avantslot».
DO $$
DECLARE
  shop_ids uuid[];
BEGIN
  SELECT array_agg(id) INTO shop_ids
  FROM public.catalog_shops
  WHERE site_url ~* '^https?://(www\.)?avantslot\.com(/|$)'
    OR name ~* 'avant\s*slot'
    OR adapter_key = 'avantslot';

  IF cardinality(shop_ids) > 1 THEN
    RAISE EXCEPTION 'Hay % tiendas que parecen la de Avant Slot. Deja solo una y vuelve a ejecutar.', cardinality(shop_ids);
  ELSIF cardinality(shop_ids) = 1 THEN
    UPDATE public.catalog_shops
    SET adapter_key = 'avantslot',
        site_url = 'https://avantslot.com',
        active = true,
        is_brand_store = true,
        updated_at = now()
    WHERE id = shop_ids[1];
  ELSE
    INSERT INTO public.catalog_shops (name, country_code, site_url, logo_url, adapter_key, currency, is_brand_store)
    VALUES ('Avant Slot', 'ES', 'https://avantslot.com', 'https://avantslot.com/img/logo-1777389786.jpg', 'avantslot', 'EUR', true);
  END IF;
END
$$;
