-- Logo del club (URL del proxy de imágenes; el fichero vive en Cloudflare R2, bucket lógico club-images).
-- Solo añade una columna opcional: los clubes existentes quedan sin logo.
ALTER TABLE public.clubs
  ADD COLUMN IF NOT EXISTS logo_url text;

ALTER TABLE public.clubs
  DROP CONSTRAINT IF EXISTS clubs_logo_url_length_check;
ALTER TABLE public.clubs
  ADD CONSTRAINT clubs_logo_url_length_check CHECK (logo_url IS NULL OR char_length(logo_url) <= 1000);

COMMENT ON COLUMN public.clubs.logo_url IS 'Logo del club (se muestra en la imagen «Para redes» de sus competiciones).';
