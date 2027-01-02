-- Autor de las fotos del catálogo enviadas por usuarios («Imagen proporcionada por …»).

-- Nombre que el usuario quiere que salga. NULL: no ha dicho que la foto sea suya.
ALTER TABLE public.slot_catalog_change_requests
  ADD COLUMN IF NOT EXISTS image_credit_name text;
ALTER TABLE public.slot_catalog_insert_requests
  ADD COLUMN IF NOT EXISTS image_credit_name text;

CREATE TABLE IF NOT EXISTS public.slot_catalog_image_credits (
  catalog_item_id uuid PRIMARY KEY REFERENCES public.slot_catalog_items(id) ON DELETE CASCADE,
  -- El autor solo vale para esta foto: si la ficha cambia de foto, deja de mostrarse.
  image_url text NOT NULL,
  -- Si el usuario borra su cuenta, su nombre desaparece de la ficha.
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  credit_name text NOT NULL CHECK (char_length(credit_name) BETWEEN 1 AND 60),
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.slot_catalog_image_credits IS
  'Autor de la foto de cada ficha, aprobado por un administrador. Solo lee y escribe el backend.';

CREATE INDEX IF NOT EXISTS idx_slot_catalog_image_credits_user
  ON public.slot_catalog_image_credits (user_id);

ALTER TABLE public.slot_catalog_image_credits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.slot_catalog_image_credits FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.slot_catalog_image_credits TO service_role;

NOTIFY pgrst, 'reload schema';
