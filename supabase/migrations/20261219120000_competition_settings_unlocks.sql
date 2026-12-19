-- Registro de desbloqueos de ajustes por fuerza mayor.
-- Una competición iniciada (running) o cerrada (closed) no admite cambios de configuración
-- salvo que el organizador indique un motivo; cada cambio forzado queda registrado aquí.
CREATE TABLE IF NOT EXISTS public.competition_settings_unlocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  competition_id uuid NOT NULL REFERENCES public.competitions(id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  status_at_unlock text,
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 10 AND 500),
  changes jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_competition_settings_unlocks_competition
  ON public.competition_settings_unlocks(competition_id, created_at DESC);

-- Solo el backend (service role) lee y escribe esta tabla.
ALTER TABLE public.competition_settings_unlocks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.competition_settings_unlocks FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.competition_settings_unlocks TO service_role;
