'use strict';

const { buildExportPayload } = require('./competitionExportPayload');

const RECENT_RESULTS = 3;

async function countRows(client, table, apply) {
  try {
    const { count, error } = await apply(client.from(table).select('*', { count: 'exact', head: true }));
    return error ? null : count || 0;
  } catch {
    return null;
  }
}

/**
 * Fila del club para la ficha pública. Tolera migraciones sin aplicar (logo_url, join_policy).
 * @param {import('@supabase/supabase-js').SupabaseClient} client
 * @param {string} slug
 */
async function loadPublicClubRow(client, slug) {
  const base = 'id, name, slug, description, city, website_url, leaderboard_public, owner_user_id';
  for (const extra of [', logo_url, join_policy', ', logo_url', '']) {
    const { data, error } = await client.from('clubs').select(base + extra).eq('slug', slug).maybeSingle();
    if (!error) return { data };
    if (!extra) return { error };
  }
  return { data: null };
}

/** Cifras de la cabecera. null en una cifra = no se pudo calcular (no se muestra). */
async function loadClubStats(client, club, upcomingCount) {
  const [members, ownerIsMember, competitions, circuits] = await Promise.all([
    countRows(client, 'club_members', (q) => q.eq('club_id', club.id)),
    countRows(client, 'club_members', (q) => q.eq('club_id', club.id).eq('user_id', club.owner_user_id)),
    countRows(client, 'competitions', (q) => q.eq('club_id', club.id).eq('status', 'closed')),
    countRows(client, 'circuits', (q) => q.eq('club_id', club.id)),
  ]);
  return {
    members: members == null ? null : members + (ownerIsMember ? 0 : 1),
    competitions_finished: competitions,
    circuits,
    upcoming_events: upcomingCount,
  };
}

/** Últimas competiciones cerradas y públicas del club, con su podio. */
async function loadRecentResults(client, clubId, limit = RECENT_RESULTS) {
  const { data: comps, error } = await client
    .from('competitions')
    .select('id, name, circuit_name, rounds, num_slots, created_at, updated_at, public_slug, club_id, status')
    .eq('club_id', clubId)
    .eq('status', 'closed')
    .not('public_slug', 'is', null)
    .order('updated_at', { ascending: false })
    .limit(limit);
  if (error || !comps) return [];

  const out = [];
  for (const comp of comps) {
    try {
      const built = await buildExportPayload(client, comp);
      if (built.error) continue;
      const sorted = built.payload.sortedParticipants || [];
      if (sorted.length === 0) continue;
      let eventDate = null;
      const { data: ev } = await client.from('competitions').select('event_date').eq('id', comp.id).maybeSingle();
      eventDate = ev?.event_date || null;
      out.push({
        name: comp.name,
        public_slug: comp.public_slug,
        circuit_name: comp.circuit_name || null,
        event_date: eventDate,
        finished_at: comp.updated_at || comp.created_at,
        participants: sorted.length,
        podium: sorted.slice(0, 3).map((p, i) => ({ position: p.position ?? i + 1, driver_name: p.driver_name || '-' })),
      });
    } catch {
      // Una competición con datos raros no debe tumbar la ficha.
    }
  }
  return out;
}

module.exports = { loadPublicClubRow, loadClubStats, loadRecentResults };
