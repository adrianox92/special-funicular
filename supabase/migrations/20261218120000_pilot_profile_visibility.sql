-- Ficha pública de piloto: el usuario elige qué se muestra.
-- Compatible con perfiles existentes: todo queda visible por defecto (mismo comportamiento que antes).

ALTER TABLE public.pilot_public_profiles
  ADD COLUMN IF NOT EXISTS bio text,
  ADD COLUMN IF NOT EXISTS location text,
  ADD COLUMN IF NOT EXISTS featured_vehicle_id uuid REFERENCES public.vehicles (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS sections jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS vehicles_default_visible boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS vehicles_default_show_timings boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS hidden_competition_ids uuid[] NOT NULL DEFAULT '{}'::uuid[];

COMMENT ON COLUMN public.pilot_public_profiles.bio IS 'Presentación corta del piloto (máx. 500 caracteres, validado en API).';
COMMENT ON COLUMN public.pilot_public_profiles.location IS 'Ciudad / zona opcional mostrada en la ficha.';
COMMENT ON COLUMN public.pilot_public_profiles.featured_vehicle_id IS 'Vehículo destacado en la cabecera de la ficha (debe ser visible).';
COMMENT ON COLUMN public.pilot_public_profiles.sections IS 'Mapa sección -> boolean (stats, brands, collection, best_times, voltage, upcoming_competitions, palmares, participated, organized, clubs, compare). Clave ausente = visible.';
COMMENT ON COLUMN public.pilot_public_profiles.vehicles_default_visible IS 'Visibilidad de vehículos sin fila en pilot_public_profile_vehicles (p. ej. recién añadidos).';
COMMENT ON COLUMN public.pilot_public_profiles.vehicles_default_show_timings IS 'Si se muestran los tiempos de vehículos sin fila en pilot_public_profile_vehicles.';
COMMENT ON COLUMN public.pilot_public_profiles.hidden_competition_ids IS 'Competiciones próximas que el piloto no quiere mostrar en su ficha.';

CREATE TABLE IF NOT EXISTS public.pilot_public_profile_vehicles (
  vehicle_id uuid NOT NULL PRIMARY KEY REFERENCES public.vehicles (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  visible boolean NOT NULL DEFAULT true,
  show_timings boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pilot_public_profile_vehicles_user_id
  ON public.pilot_public_profile_vehicles (user_id);

COMMENT ON TABLE public.pilot_public_profile_vehicles IS 'Por vehículo: si aparece en la ficha pública del piloto y si se muestran sus tiempos.';

ALTER TABLE public.pilot_public_profile_vehicles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS pilot_public_profile_vehicles_select_own ON public.pilot_public_profile_vehicles;
CREATE POLICY pilot_public_profile_vehicles_select_own
  ON public.pilot_public_profile_vehicles FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS pilot_public_profile_vehicles_insert_own ON public.pilot_public_profile_vehicles;
CREATE POLICY pilot_public_profile_vehicles_insert_own
  ON public.pilot_public_profile_vehicles FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS pilot_public_profile_vehicles_update_own ON public.pilot_public_profile_vehicles;
CREATE POLICY pilot_public_profile_vehicles_update_own
  ON public.pilot_public_profile_vehicles FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS pilot_public_profile_vehicles_delete_own ON public.pilot_public_profile_vehicles;
CREATE POLICY pilot_public_profile_vehicles_delete_own
  ON public.pilot_public_profile_vehicles FOR DELETE
  USING (auth.uid() = user_id);
