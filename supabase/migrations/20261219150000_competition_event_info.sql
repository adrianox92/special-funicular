-- Fecha, hora y lugar del evento de una competición (todos opcionales).
-- Solo añade columnas: las competiciones existentes quedan con NULL.
ALTER TABLE public.competitions
  ADD COLUMN IF NOT EXISTS event_date date,
  ADD COLUMN IF NOT EXISTS start_time time,
  ADD COLUMN IF NOT EXISTS location text;

ALTER TABLE public.competitions
  DROP CONSTRAINT IF EXISTS competitions_location_length_check;
ALTER TABLE public.competitions
  ADD CONSTRAINT competitions_location_length_check CHECK (location IS NULL OR char_length(location) <= 500);

CREATE INDEX IF NOT EXISTS competitions_event_date_idx ON public.competitions (event_date);

COMMENT ON COLUMN public.competitions.event_date IS 'Día en que se corre la competición (opcional).';
COMMENT ON COLUMN public.competitions.start_time IS 'Hora de inicio local (opcional, requiere event_date).';
COMMENT ON COLUMN public.competitions.location IS 'Lugar del evento en texto libre (opcional).';
