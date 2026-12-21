-- Cómo se entra en un club desde su ficha pública:
--   invite   = solo con invitación (comportamiento de siempre, por defecto)
--   open     = cualquier usuario registrado entra al momento
--   approval = el usuario lo solicita y un administrador lo acepta o rechaza
ALTER TABLE public.clubs
  ADD COLUMN IF NOT EXISTS join_policy text NOT NULL DEFAULT 'invite';

ALTER TABLE public.clubs
  DROP CONSTRAINT IF EXISTS clubs_join_policy_check;
ALTER TABLE public.clubs
  ADD CONSTRAINT clubs_join_policy_check CHECK (join_policy IN ('invite', 'open', 'approval'));

COMMENT ON COLUMN public.clubs.join_policy IS 'Acceso desde la ficha pública: invite | open | approval.';

CREATE TABLE IF NOT EXISTS public.club_join_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  message text CHECK (message IS NULL OR char_length(message) <= 500),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  decided_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  UNIQUE (club_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_club_join_requests_club_status ON public.club_join_requests (club_id, status);

-- Solo el backend (service role) lee y escribe solicitudes.
ALTER TABLE public.club_join_requests ENABLE ROW LEVEL SECURITY;
