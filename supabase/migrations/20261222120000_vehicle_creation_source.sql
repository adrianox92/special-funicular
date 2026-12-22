-- Origen del alta de cada vehículo del garaje.
-- Filas históricas quedan NULL a propósito: no se infiere ni se rellena el pasado.
-- 'mcp' no está permitido: el MCP aún no crea vehículos.

ALTER TABLE public.vehicles
  ADD COLUMN IF NOT EXISTS creation_source text;

ALTER TABLE public.vehicles
  DROP CONSTRAINT IF EXISTS vehicles_creation_source_check;

ALTER TABLE public.vehicles
  ADD CONSTRAINT vehicles_creation_source_check
  CHECK (
    creation_source IS NULL
    OR creation_source IN ('manual', 'catalog', 'barcode_scan', 'import', 'api')
  );

COMMENT ON COLUMN public.vehicles.creation_source IS
  'Cómo se dio de alta el vehículo: manual, catalog, barcode_scan, import o api. NULL = histórico anterior a esta columna.';

CREATE INDEX IF NOT EXISTS idx_vehicles_creation_source
  ON public.vehicles (creation_source)
  WHERE creation_source IS NOT NULL;

CREATE OR REPLACE FUNCTION public.prevent_vehicle_creation_source_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD.creation_source IS DISTINCT FROM NEW.creation_source THEN
    NEW.creation_source := OLD.creation_source;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_vehicles_immutable_creation_source ON public.vehicles;
CREATE TRIGGER trg_vehicles_immutable_creation_source
  BEFORE UPDATE ON public.vehicles
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_vehicle_creation_source_change();
