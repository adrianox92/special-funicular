-- Revisión parcial de ediciones propuestas al catálogo:
-- se puede aprobar un subconjunto de campos y dejar constancia de lo aplicado/descartado.
-- Compatible con filas existentes (columnas nuevas nullable; status previos siguen válidos).

ALTER TABLE public.slot_catalog_change_requests
  ADD COLUMN IF NOT EXISTS applied_fields jsonb,
  ADD COLUMN IF NOT EXISTS rejected_fields jsonb;

COMMENT ON COLUMN public.slot_catalog_change_requests.applied_fields IS
  'Nombres de campo del proposed_patch aplicados al ítem en la revisión. NULL en solicitudes anteriores a este cambio.';
COMMENT ON COLUMN public.slot_catalog_change_requests.rejected_fields IS
  'Nombres de campo del proposed_patch descartados en la revisión. NULL en solicitudes anteriores a este cambio.';

DO $$
DECLARE
  rec record;
BEGIN
  FOR rec IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'slot_catalog_change_requests'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%status%'
      AND pg_get_constraintdef(c.oid) ILIKE '%pending%'
  LOOP
    EXECUTE format('ALTER TABLE public.slot_catalog_change_requests DROP CONSTRAINT %I', rec.conname);
  END LOOP;

  ALTER TABLE public.slot_catalog_change_requests
    ADD CONSTRAINT slot_catalog_change_requests_status_check
    CHECK (status IN ('pending', 'approved', 'rejected', 'partially_approved'));
END $$;
