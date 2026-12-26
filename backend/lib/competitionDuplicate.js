/**
 * Duplicar una competición: misma configuración, categorías, reglas de puntos y
 * circuitos por tramo. Opcionalmente copia la lista de pilotos (sin tiempos).
 * La copia nace en borrador, con un enlace público nuevo y sin fecha, plazo,
 * tiempos, inscripciones ni enlace de árbitro.
 */

/** Campos de la competición que se copian tal cual. */
const COPIED_COMPETITION_FIELDS = [
  'num_slots',
  'rounds',
  'laps_per_round',
  'circuit_id',
  'circuit_name',
  'club_id',
  'is_multi_stage',
  'regulation_url',
  'location',
  'num_lanes',
  'heat_mode',
  'lane_rotation',
  'start_grid',
];

/** Columnas que nunca se copian de las filas hijas. */
const CHILD_OMIT = new Set(['id', 'competition_id', 'created_at', 'updated_at']);

const PARTICIPANT_OMIT = new Set([...CHILD_OMIT, 'signup_id', 'qualifying_time_ms']);

function stripRow(row, omit = CHILD_OMIT) {
  const out = {};
  Object.entries(row || {}).forEach(([k, v]) => {
    if (!omit.has(k)) out[k] = v;
  });
  return out;
}

/**
 * Construye la fila de la nueva competición.
 * @param {object} source competición original (select *)
 * @param {{ name: string, organizer: string, publicSlug: string }} opts
 */
function buildDuplicateCompetitionRow(source, { name, organizer, publicSlug }) {
  const row = {
    name,
    public_slug: publicSlug,
    organizer,
    status: 'draft',
  };
  COPIED_COMPETITION_FIELDS.forEach((k) => {
    if (Object.prototype.hasOwnProperty.call(source, k) && source[k] !== undefined) {
      row[k] = source[k];
    }
  });
  row.is_multi_stage = Boolean(source.is_multi_stage);
  return row;
}

/** Nombre por defecto de la copia. */
function defaultCopyName(name, suffix = '(copia)') {
  const base = String(name || '').trim();
  const out = `${base} ${suffix}`.trim();
  return out.slice(0, 200);
}

async function selectAll(client, table, competitionId) {
  const { data, error } = await client.from(table).select('*').eq('competition_id', competitionId);
  if (error) throw new Error(`${table}: ${error.message}`);
  return data || [];
}

async function insertMany(client, table, rows, select) {
  if (!rows.length) return [];
  const q = client.from(table).insert(rows);
  const { data, error } = select ? await q.select(select) : await q;
  if (error) throw new Error(`${table}: ${error.message}`);
  return data || [];
}

/**
 * @param {object} client Supabase (service role)
 * @param {object} source competición original (select *)
 * @param {{ name: string, organizer: string, publicSlug: string, includeParticipants?: boolean }} opts
 * @returns {Promise<{ competition: object, copied: { categories: number, rules: number, stages: number, participants: number } }>}
 */
async function duplicateCompetition(client, source, opts) {
  const row = buildDuplicateCompetitionRow(source, opts);
  const { data: created, error } = await client.from('competitions').insert([row]).select().single();
  if (error) throw new Error(error.message);

  try {
    const [categories, rules, stages] = await Promise.all([
      selectAll(client, 'competition_categories', source.id),
      selectAll(client, 'competition_rules', source.id),
      selectAll(client, 'competition_round_stages', source.id),
    ]);

    // Categorías una a una para conservar el mapeo id antiguo → id nuevo.
    const categoryMap = new Map();
    for (const cat of categories) {
      const payload = { ...stripRow(cat), competition_id: created.id };
      // El fichero de reglamento es de la original; se mantiene solo el enlace.
      delete payload.regulation_file_path;
      delete payload.regulation_file_name;
      const [inserted] = await insertMany(client, 'competition_categories', [payload], 'id');
      categoryMap.set(cat.id, inserted?.id ?? null);
    }
    const mapCategory = (id) => (id == null ? null : categoryMap.get(id) ?? null);

    await insertMany(
      client,
      'competition_rules',
      rules.map((r) => ({ ...stripRow(r), competition_id: created.id, category_id: mapCategory(r.category_id) })),
    );

    await insertMany(
      client,
      'competition_round_stages',
      stages
        .filter((s) => s.round_number <= (created.rounds || 0))
        .map((s) => ({ ...stripRow(s), competition_id: created.id })),
    );

    let participantsCopied = 0;
    if (opts.includeParticipants) {
      const participants = await selectAll(client, 'competition_participants', source.id);
      const rows = participants
        .slice(0, created.num_slots || participants.length)
        .map((p) => ({
          ...stripRow(p, PARTICIPANT_OMIT),
          competition_id: created.id,
          category_id: mapCategory(p.category_id),
        }));
      await insertMany(client, 'competition_participants', rows);
      participantsCopied = rows.length;
    }

    return {
      competition: created,
      copied: {
        categories: categories.length,
        rules: rules.length,
        stages: stages.length,
        participants: participantsCopied,
      },
    };
  } catch (e) {
    // Sin transacciones en PostgREST: si falla algo, se borra la copia a medias (cascada).
    await client.from('competitions').delete().eq('id', created.id);
    throw e;
  }
}

module.exports = {
  duplicateCompetition,
  buildDuplicateCompetitionRow,
  defaultCopyName,
  COPIED_COMPETITION_FIELDS,
};
