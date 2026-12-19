-- Carriles y formato de mangas de una competición (todos opcionales).
-- Slot Lap Timer y DS-200 manager los leen en vez de deducirlos de las plazas o del circuito.
ALTER TABLE public.competitions
  ADD COLUMN IF NOT EXISTS num_lanes smallint,
  ADD COLUMN IF NOT EXISTS heat_mode text,
  ADD COLUMN IF NOT EXISTS lane_rotation boolean;

ALTER TABLE public.competitions
  DROP CONSTRAINT IF EXISTS competitions_num_lanes_check;
ALTER TABLE public.competitions
  ADD CONSTRAINT competitions_num_lanes_check CHECK (num_lanes IS NULL OR (num_lanes BETWEEN 1 AND 16));

ALTER TABLE public.competitions
  DROP CONSTRAINT IF EXISTS competitions_heat_mode_check;
ALTER TABLE public.competitions
  ADD CONSTRAINT competitions_heat_mode_check CHECK (heat_mode IS NULL OR heat_mode IN ('SIMULTANEOUS', 'RALLY'));

COMMENT ON COLUMN public.competitions.num_lanes IS 'Carriles que se usan en la competición (1-16). NULL: los del circuito.';
COMMENT ON COLUMN public.competitions.heat_mode IS 'SIMULTANEOUS: varios pilotos a la vez, uno por carril. RALLY: un piloto por manga, pasando por cada carril.';
COMMENT ON COLUMN public.competitions.lane_rotation IS 'Solo SIMULTANEOUS: cada piloto corre una ronda en cada carril.';
