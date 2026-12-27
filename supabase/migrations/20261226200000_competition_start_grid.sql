-- Parrilla de una competición: cómo se decide el orden de salida y el carril de cada piloto.
-- Las mangas no se guardan: se deducen del orden, los carriles y estos ajustes.
ALTER TABLE public.competitions
  ADD COLUMN IF NOT EXISTS start_grid jsonb;

ALTER TABLE public.competition_participants
  ADD COLUMN IF NOT EXISTS qualifying_time_ms integer,
  ADD COLUMN IF NOT EXISTS start_lane smallint;

ALTER TABLE public.competition_participants
  DROP CONSTRAINT IF EXISTS competition_participants_qualifying_time_check;
ALTER TABLE public.competition_participants
  ADD CONSTRAINT competition_participants_qualifying_time_check
  CHECK (qualifying_time_ms IS NULL OR qualifying_time_ms > 0);

ALTER TABLE public.competition_participants
  DROP CONSTRAINT IF EXISTS competition_participants_start_lane_check;
ALTER TABLE public.competition_participants
  ADD CONSTRAINT competition_participants_start_lane_check
  CHECK (start_lane IS NULL OR (start_lane BETWEEN 1 AND 16));

COMMENT ON COLUMN public.competitions.start_grid IS 'Ajustes de la parrilla: order_mode, by_category, qualifying_order, lane_mode, mix_categories. NULL: orden manual, carril según orden.';
COMMENT ON COLUMN public.competition_participants.qualifying_time_ms IS 'Tiempo de clasificatoria en milisegundos. No puntúa ni cuenta como tiempo de carrera.';
COMMENT ON COLUMN public.competition_participants.start_lane IS 'Carril elegido o sorteado para la ronda 1. NULL: el que toque según el orden.';
