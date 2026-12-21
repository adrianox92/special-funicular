-- Integración automática con SmartRace (Data Interface).
-- SmartRace hace POST a /api/sync/smartrace/<token> con { time, event_type, event_data }.
-- El backend guarda el evento crudo, lo agrupa en sesiones y crea vehicle_timings para
-- los coches que el usuario ha vinculado a su garaje.

-- 1) Nuevo origen de tiempos
ALTER TABLE public.vehicle_timings DROP CONSTRAINT IF EXISTS vehicle_timings_recorded_from_check;
ALTER TABLE public.vehicle_timings
  ADD CONSTRAINT vehicle_timings_recorded_from_check
  CHECK (recorded_from IN ('web', 'lap_timer', 'slot_race_manager', 'import', 'smartrace'));

-- 2) Tokens de integración (solo escritura, uno activo por usuario y fuente)
CREATE TABLE IF NOT EXISTS public.integration_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  source text NOT NULL CHECK (source IN ('smartrace')),
  token_hash text NOT NULL UNIQUE,
  token_enc text,
  key_prefix text NOT NULL,
  last_track_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  last_used_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS integration_tokens_one_active_per_source
  ON public.integration_tokens (user_id, source)
  WHERE revoked_at IS NULL;

COMMENT ON TABLE public.integration_tokens IS 'Tokens de solo escritura para integraciones externas (SmartRace). Se guarda el hash SHA-256 y una copia cifrada para volver a mostrar la URL.';
COMMENT ON COLUMN public.integration_tokens.last_track_name IS 'Último circuito activo recibido (util.set_active_track); lo heredan las sesiones nuevas.';

-- 3) Sesiones agrupadas
CREATE TABLE IF NOT EXISTS public.smartrace_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  circuit_id uuid REFERENCES public.circuits (id) ON DELETE SET NULL,
  track_name text,
  type text NOT NULL DEFAULT 'training',
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'closing', 'pending', 'imported', 'discarded', 'empty')),
  close_reason text,
  lap_count integer NOT NULL DEFAULT 0,
  removed_controllers text[] NOT NULL DEFAULT '{}'::text[],
  result jsonb,
  started_at timestamptz NOT NULL DEFAULT now(),
  last_event_at timestamptz NOT NULL DEFAULT now(),
  last_received_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS smartrace_sessions_user_status
  ON public.smartrace_sessions (user_id, status, started_at DESC);
CREATE INDEX IF NOT EXISTS smartrace_sessions_open_received
  ON public.smartrace_sessions (last_received_at)
  WHERE status IN ('open', 'closing');

COMMENT ON COLUMN public.smartrace_sessions.last_event_at IS 'Hora del último evento según el dispositivo (campo time de SmartRace).';
COMMENT ON COLUMN public.smartrace_sessions.last_received_at IS 'Hora del servidor al recibir el último evento; se usa para cerrar por inactividad.';

COMMENT ON COLUMN public.smartrace_sessions.status IS 'open: recibiendo vueltas; closing: SmartRace marcó ended y se espera event.end; pending: hay coches sin vincular; imported: todo guardado o descartado; discarded: descartada por el usuario; empty: sin vueltas.';

-- 4) Eventos crudos (idempotentes)
CREATE TABLE IF NOT EXISTS public.smartrace_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  session_id uuid REFERENCES public.smartrace_sessions (id) ON DELETE SET NULL,
  event_type text NOT NULL,
  event_time timestamptz NOT NULL,
  event_time_ms bigint NOT NULL,
  controller_id text NOT NULL DEFAULT '',
  lap integer NOT NULL DEFAULT 0,
  payload jsonb NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  CONSTRAINT smartrace_events_idempotency UNIQUE (user_id, event_time_ms, event_type, controller_id, lap)
);

CREATE INDEX IF NOT EXISTS smartrace_events_unprocessed
  ON public.smartrace_events (user_id, event_time_ms, id)
  WHERE processed_at IS NULL;
CREATE INDEX IF NOT EXISTS smartrace_events_session
  ON public.smartrace_events (session_id, event_type);

-- 5) Coches de cada sesión (una fila por mando)
CREATE TABLE IF NOT EXISTS public.smartrace_session_cars (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES public.smartrace_sessions (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  controller_id text NOT NULL,
  external_car_id text NOT NULL,
  external_name text,
  driver_name text,
  laps integer NOT NULL DEFAULT 0,
  best_lap_ms integer,
  total_ms bigint,
  lap_times jsonb NOT NULL DEFAULT '[]'::jsonb,
  vehicle_id uuid REFERENCES public.vehicles (id) ON DELETE SET NULL,
  vehicle_timing_id uuid REFERENCES public.vehicle_timings (id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'imported', 'ignored', 'error')),
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT smartrace_session_cars_unique UNIQUE (session_id, controller_id)
);

CREATE INDEX IF NOT EXISTS smartrace_session_cars_user_status
  ON public.smartrace_session_cars (user_id, status);
CREATE INDEX IF NOT EXISTS smartrace_session_cars_external
  ON public.smartrace_session_cars (user_id, external_car_id);

-- 6) Vínculo permanente coche externo -> vehículo del garaje
CREATE TABLE IF NOT EXISTS public.external_vehicle_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  source text NOT NULL CHECK (source IN ('smartrace')),
  external_car_id text NOT NULL,
  external_name text,
  vehicle_id uuid NOT NULL REFERENCES public.vehicles (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT external_vehicle_links_unique UNIQUE (user_id, source, external_car_id)
);

-- RLS: el backend escribe con service role; el usuario solo lee lo suyo.
ALTER TABLE public.integration_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.smartrace_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.smartrace_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.smartrace_session_cars ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.external_vehicle_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS smartrace_sessions_select_own ON public.smartrace_sessions;
CREATE POLICY smartrace_sessions_select_own ON public.smartrace_sessions
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS smartrace_session_cars_select_own ON public.smartrace_session_cars;
CREATE POLICY smartrace_session_cars_select_own ON public.smartrace_session_cars
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS external_vehicle_links_select_own ON public.external_vehicle_links;
CREATE POLICY external_vehicle_links_select_own ON public.external_vehicle_links
  FOR SELECT USING (auth.uid() = user_id);
