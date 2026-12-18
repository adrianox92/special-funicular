'use strict';

const { attachCompetitionEventDates } = require('./leagueSeasonCalendar');
const { selectUpcomingCompetitions } = require('./pilotProfileVisibility');

const COMPETITION_EMBED = 'competitions(id, name, public_slug, status, circuit_name, created_at, num_slots)';

const PARTICIPANT_SELECT = `
  id,
  driver_name,
  competition_id,
  vehicle_id,
  registered_by,
  ${COMPETITION_EMBED}
`;

/**
 * Filas de competition_participants del piloto (inscrito por él o con uno de sus coches).
 * @param {import('@supabase/supabase-js').SupabaseClient} client
 * @param {string} userId
 * @param {string[]} vehicleIds
 */
async function loadParticipantRows(client, userId, vehicleIds) {
  const [r1, r2] = await Promise.all([
    client.from('competition_participants').select(PARTICIPANT_SELECT).eq('registered_by', userId),
    vehicleIds.length > 0
      ? client.from('competition_participants').select(PARTICIPANT_SELECT).in('vehicle_id', vehicleIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (r1.error) throw r1.error;
  if (r2.error) throw r2.error;
  return [...(r1.data || []), ...(r2.data || [])];
}

/**
 * Competiciones próximas (publicadas o en curso) en las que participa o está inscrito el piloto.
 * Devuelve todas, sin aplicar las ocultas por el usuario; cada item lleva `hidden`.
 * @param {import('@supabase/supabase-js').SupabaseClient} client
 * @param {{ userId: string, vehicleIds: string[], participantRows?: object[], hiddenIds?: string[], today?: string }} opts
 */
async function loadUpcomingCompetitions(client, opts) {
  const { userId, vehicleIds = [], hiddenIds = [], today } = opts;
  const participantRows = opts.participantRows || (await loadParticipantRows(client, userId, vehicleIds));

  let signupRows = [];
  if (vehicleIds.length > 0) {
    const { data, error } = await client
      .from('competition_signups')
      .select(`id, vehicle_id, is_waitlist, competition_id, ${COMPETITION_EMBED}`)
      .in('vehicle_id', vehicleIds);
    if (error) {
      console.error('loadUpcomingCompetitions signups', error);
    } else {
      signupRows = data || [];
    }
  }

  /** @type {Map<string, object>} */
  const byComp = new Map();
  const add = (row, role) => {
    const c = row?.competitions;
    if (!c?.id) return;
    const prev = byComp.get(c.id);
    // Participante confirmado gana a inscripción; inscripción gana a lista de espera.
    const rank = { participant: 0, signup: 1, waitlist: 2 };
    if (prev && rank[prev.role] <= rank[role]) return;
    byComp.set(c.id, {
      id: c.id,
      name: c.name,
      public_slug: c.public_slug,
      status: c.status,
      circuit_name: c.circuit_name,
      created_at: c.created_at,
      role,
      vehicle_id: row.vehicle_id || null,
    });
  };

  for (const p of participantRows) add(p, 'participant');
  for (const s of signupRows) add(s, s.is_waitlist ? 'waitlist' : 'signup');

  const candidates = [...byComp.values()].filter((c) => {
    const s = String(c.status || '').toLowerCase();
    return s === 'published' || s === 'running';
  });
  if (candidates.length === 0) return [];

  const dated = await attachCompetitionEventDates(client, candidates);
  const upcoming = selectUpcomingCompetitions(dated, { today });
  const hidden = new Set(hiddenIds);
  return upcoming.map((c) => ({
    id: c.id,
    name: c.name,
    public_slug: c.public_slug,
    status: c.status,
    circuit_name: c.circuit_name,
    event_date: c.event_date || null,
    event_start_time: c.event_start_time || null,
    role: c.role,
    vehicle_id: c.vehicle_id,
    hidden: hidden.has(c.id),
  }));
}

module.exports = {
  PARTICIPANT_SELECT,
  loadParticipantRows,
  loadUpcomingCompetitions,
};
