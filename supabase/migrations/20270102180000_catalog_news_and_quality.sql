-- Mantenimiento automático del catálogo.
-- 1) slot_catalog_news: coches que venden las tiendas y no tienen ficha.
-- 2) slot_catalog_issues y slot_catalog_photo_checks: avisos de fichas que parecen estar mal.

CREATE TABLE IF NOT EXISTS public.slot_catalog_news (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Referencia sin espacios ni guiones: la misma en todas las tiendas.
  reference_code text NOT NULL UNIQUE,
  reference text NOT NULL,
  ean text,
  shop_name text NOT NULL,
  shops jsonb NOT NULL DEFAULT '[]'::jsonb,
  in_stock boolean NOT NULL DEFAULT false,
  -- Ficha que podría ser este mismo coche con otra referencia.
  similar_item_id uuid REFERENCES public.slot_catalog_items(id) ON DELETE SET NULL,
  -- Datos leídos del nombre. read_at NULL: aún sin leer.
  manufacturer_id uuid REFERENCES public.slot_catalog_brands(id) ON DELETE SET NULL,
  model_name text,
  vehicle_type text,
  dorsal text,
  is_car boolean NOT NULL DEFAULT true,
  read_at timestamptz,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'created', 'linked', 'dismissed')),
  catalog_item_id uuid REFERENCES public.slot_catalog_items(id) ON DELETE SET NULL,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);

COMMENT ON TABLE public.slot_catalog_news IS
  'Coches vistos en las tiendas que no están en el catálogo. Solo escribe el backend.';
COMMENT ON COLUMN public.slot_catalog_news.shops IS
  'Una entrada por tienda: shop, url, name, price, currency, in_stock.';
COMMENT ON COLUMN public.slot_catalog_news.status IS
  'pending | created (ficha nueva) | linked (alias de una ficha) | dismissed (descartado).';

CREATE INDEX IF NOT EXISTS idx_slot_catalog_news_pending
  ON public.slot_catalog_news (is_car, first_seen_at DESC, id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_slot_catalog_news_manufacturer
  ON public.slot_catalog_news (manufacturer_id);
CREATE INDEX IF NOT EXISTS idx_slot_catalog_news_similar
  ON public.slot_catalog_news (similar_item_id);
CREATE INDEX IF NOT EXISTS idx_slot_catalog_news_item
  ON public.slot_catalog_news (catalog_item_id);

CREATE TABLE IF NOT EXISTS public.slot_catalog_issues (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  catalog_item_id uuid NOT NULL REFERENCES public.slot_catalog_items(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('duplicate', 'data', 'photo')),
  -- Identifica el dato que falla: si cambia y sigue mal, es otro aviso.
  issue_key text NOT NULL,
  detail text NOT NULL,
  other_item_id uuid REFERENCES public.slot_catalog_items(id) ON DELETE CASCADE,
  dismissed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (catalog_item_id, kind, issue_key)
);

COMMENT ON TABLE public.slot_catalog_issues IS
  'Avisos de fichas que parecen estar mal. No cambian la ficha: los revisa un administrador.';
COMMENT ON COLUMN public.slot_catalog_issues.dismissed IS
  'true: un administrador lo ha quitado y no vuelve a salir mientras el dato no cambie.';

CREATE INDEX IF NOT EXISTS idx_slot_catalog_issues_open
  ON public.slot_catalog_issues (kind, created_at DESC, id) WHERE NOT dismissed;
CREATE INDEX IF NOT EXISTS idx_slot_catalog_issues_other
  ON public.slot_catalog_issues (other_item_id);

-- Una fila por ficha con la foto ya revisada, para no repetirla ni pagarla dos veces.
CREATE TABLE IF NOT EXISTS public.slot_catalog_photo_checks (
  catalog_item_id uuid PRIMARY KEY REFERENCES public.slot_catalog_items(id) ON DELETE CASCADE,
  image_url text NOT NULL,
  model_name text NOT NULL,
  dorsal text NOT NULL DEFAULT '',
  checked_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.slot_catalog_photo_checks IS
  'Fotos ya revisadas. Si cambia la foto, el nombre o el dorsal, la ficha vuelve a estar pendiente.';

CREATE OR REPLACE VIEW public.slot_catalog_photo_pending
WITH (security_invoker = true) AS
SELECT i.id, i.reference, b.name AS manufacturer, i.model_name, i.dorsal, i.image_url
FROM public.slot_catalog_items i
JOIN public.slot_catalog_brands b ON b.id = i.manufacturer_id
LEFT JOIN public.slot_catalog_photo_checks c
  ON c.catalog_item_id = i.id
  AND c.image_url = i.image_url
  AND c.model_name = i.model_name
  AND c.dorsal = COALESCE(i.dorsal, '')
WHERE i.image_url <> ''
  AND c.catalog_item_id IS NULL;

ALTER TABLE public.slot_catalog_news ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.slot_catalog_issues ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.slot_catalog_photo_checks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.slot_catalog_news, public.slot_catalog_issues, public.slot_catalog_photo_checks,
  public.slot_catalog_photo_pending FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.slot_catalog_news, public.slot_catalog_issues,
  public.slot_catalog_photo_checks TO service_role;
GRANT SELECT ON public.slot_catalog_photo_pending TO service_role;

NOTIFY pgrst, 'reload schema';
