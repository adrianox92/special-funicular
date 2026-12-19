-- Avisos por email a pilotos de competiciones (aprobada, lista de espera, resultados).
-- Solo añade columnas: sin la migración los avisos de resultados no se envían.

-- Email de contacto copiado de la inscripción al aprobarla (la inscripción se borra después).
-- Solo se usa para avisos de esa competición; no se expone en las páginas públicas.
ALTER TABLE public.competition_participants
  ADD COLUMN IF NOT EXISTS contact_email text;

-- Evita repetir el aviso de resultados si se reabre y se vuelve a cerrar.
ALTER TABLE public.competitions
  ADD COLUMN IF NOT EXISTS results_notified_at timestamptz;

COMMENT ON COLUMN public.competition_participants.contact_email IS
  'Email de la inscripción pública aprobada; solo para avisos de la competición.';
COMMENT ON COLUMN public.competitions.results_notified_at IS
  'Cuándo se envió el aviso de resultados publicados a los pilotos.';
