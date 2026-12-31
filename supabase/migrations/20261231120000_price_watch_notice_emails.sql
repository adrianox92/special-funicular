-- «Lo busco»: qué avisos ya se han enviado (o descartado) por email.
-- Sin esta columna el backend no envía correos: los avisos de la campana siguen igual.

ALTER TABLE public.catalog_price_watch_notices
  ADD COLUMN IF NOT EXISTS emailed_at timestamptz;

COMMENT ON COLUMN public.catalog_price_watch_notices.emailed_at IS
  'Cuándo se incluyó el aviso en un email. También se rellena, sin enviar, si el usuario no quiere estos emails.';

CREATE INDEX IF NOT EXISTS idx_catalog_price_watch_notices_pending_email
  ON public.catalog_price_watch_notices (id)
  WHERE emailed_at IS NULL AND watch_id IS NOT NULL;

NOTIFY pgrst, 'reload schema';
