-- Slot Intelligence: «MHR» es Model Hobby Red. Con la misma clave, sus compras se suman
-- a las de la tienda y dejan de salir como «sin conectar».
CREATE OR REPLACE FUNCTION public.slot_intelligence_place_key(p_raw text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  WITH raw AS (
    SELECT NULLIF(btrim(COALESCE(p_raw, '')), '') AS src
  ),
  folded AS (
    SELECT regexp_replace(
      translate(
        lower(src),
        'áéíóúüñàèìòùâêîôûäëïöüç',
        'aeiouunaeiouaeiouaeiouc'
      ),
      '[^a-z0-9]+',
      ' ',
      'g'
    ) AS s
    FROM raw
  ),
  compact AS (
    SELECT NULLIF(
      array_to_string(
        ARRAY(
          SELECT tok
          FROM unnest(
            string_to_array(regexp_replace(btrim(s), '[[:space:]]+', ' ', 'g'), ' ')
          ) AS tok
          WHERE tok <> ''
            AND tok NOT IN (
              'shop', 'online', 'store', 'web', 'www', 'net', 'com', 'es', 'persona', 'en'
            )
        ),
        ''
      ),
      ''
    ) AS key
    FROM folded
  ),
  clean AS (
    SELECT NULLIF(
      regexp_replace(
        regexp_replace(key, '(shop|store|online|web)$', ''),
        'garage',
        'garaje',
        'g'
      ),
      ''
    ) AS key
    FROM compact
  )
  -- Siglas con las que los usuarios apuntan una tienda.
  SELECT CASE key WHEN 'mhr' THEN 'modelhobbyred' ELSE key END
  FROM clean;
$$;

-- Rocafort. El cron de ofertas la lee con el adaptador «rocafort».
INSERT INTO public.catalog_shops (name, country_code, site_url, logo_url, adapter_key, currency)
SELECT 'Rocafort', 'ES', 'https://rocafort.com', 'https://rocafort.com/wp-content/uploads/2019/07/logo-rocafort-300x63-1.png', 'rocafort', 'EUR'
WHERE NOT EXISTS (SELECT 1 FROM public.catalog_shops WHERE adapter_key = 'rocafort');
