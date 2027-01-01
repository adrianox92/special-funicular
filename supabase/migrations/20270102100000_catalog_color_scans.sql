-- Color de las fichas del catálogo a partir de su foto.
-- Una fila por ficha ya analizada: permite no repetir (ni pagar) la misma foto,
-- ver qué colores puso el análisis y quitarlos.

CREATE TABLE IF NOT EXISTS public.slot_catalog_color_scans (
  catalog_item_id uuid PRIMARY KEY REFERENCES public.slot_catalog_items(id) ON DELETE CASCADE,
  image_url text NOT NULL,
  color text,
  scanned_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.slot_catalog_color_scans IS
  'Fichas cuya foto ya se ha analizado para rellenar spec_color.';
COMMENT ON COLUMN public.slot_catalog_color_scans.image_url IS
  'Foto analizada. Si la ficha cambia de foto, vuelve a estar pendiente.';
COMMENT ON COLUMN public.slot_catalog_color_scans.color IS
  'Color guardado en la ficha. NULL: la foto no lo dejaba claro o un administrador lo quitó.';

CREATE INDEX IF NOT EXISTS idx_slot_catalog_color_scans_scanned_at
  ON public.slot_catalog_color_scans (scanned_at DESC);

ALTER TABLE public.slot_catalog_color_scans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.slot_catalog_color_scans FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.slot_catalog_color_scans TO service_role;

-- Un color en blanco es lo mismo que no tener color.
UPDATE public.slot_catalog_items SET spec_color = NULL WHERE btrim(spec_color) = '';

-- Fichas con foto, sin color y con esa foto sin analizar.
CREATE OR REPLACE VIEW public.slot_catalog_color_pending
WITH (security_invoker = true) AS
SELECT i.id, i.reference, b.name AS manufacturer, i.model_name, i.image_url
FROM public.slot_catalog_items i
JOIN public.slot_catalog_brands b ON b.id = i.manufacturer_id
LEFT JOIN public.slot_catalog_color_scans s
  ON s.catalog_item_id = i.id AND s.image_url = i.image_url
WHERE i.spec_color IS NULL
  AND i.image_url <> ''
  AND s.catalog_item_id IS NULL;

REVOKE ALL ON public.slot_catalog_color_pending FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.slot_catalog_color_pending TO service_role;

NOTIFY pgrst, 'reload schema';
