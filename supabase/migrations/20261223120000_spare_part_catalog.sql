-- Catálogo común de recambios. El alta de inventario lo usa para sugerir piezas
-- y rellenar sus datos. Lo llena el cron desde los listados de las tiendas.
CREATE TABLE IF NOT EXISTS public.spare_part_catalog (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Referencia sin espacios ni guiones. Una solo numérica lleva la marca delante (NSR3032).
  reference_code text NOT NULL UNIQUE,
  reference text NOT NULL,
  name text NOT NULL,
  brand text,
  -- Mismas categorías que inventory_items. NULL si el listado no permite saberla.
  category text,
  teeth integer CHECK (teeth IS NULL OR teeth > 0),
  rpm integer CHECK (rpm IS NULL OR rpm > 0),
  size text,
  -- Nombre, marca, referencia y tipo en minúsculas y sin acentos, para buscar.
  search_text text NOT NULL,
  source_url text,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_spare_part_catalog_last_seen
  ON public.spare_part_catalog (last_seen_at DESC);

COMMENT ON TABLE public.spare_part_catalog IS
  'Recambios de slot que se sugieren al dar de alta en el inventario. Solo escribe el backend.';

ALTER TABLE public.spare_part_catalog ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS spare_part_catalog_select ON public.spare_part_catalog;
CREATE POLICY spare_part_catalog_select ON public.spare_part_catalog
  FOR SELECT TO authenticated USING (true);

REVOKE ALL ON public.spare_part_catalog FROM anon, authenticated;
GRANT SELECT ON public.spare_part_catalog TO authenticated;
GRANT ALL ON public.spare_part_catalog TO service_role;
