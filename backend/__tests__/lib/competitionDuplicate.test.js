'use strict';

const {
  duplicateCompetition,
  buildDuplicateCompetitionRow,
  defaultCopyName,
} = require('../../lib/competitionDuplicate');

/** Cliente Supabase mínimo en memoria para insert/select/delete. */
function memoryClient(tables) {
  let seq = 0;
  const log = [];
  const from = (table) => {
    tables[table] = tables[table] || [];
    const filters = [];
    let pendingInsert = null;
    const api = {
      select() {
        return api;
      },
      eq(col, val) {
        filters.push([col, val]);
        return api;
      },
      single() {
        return Promise.resolve({ data: pendingInsert[0], error: null });
      },
      insert(rows) {
        if (tables.__failOn === table) {
          return Object.assign(Promise.resolve({ data: null, error: { message: 'boom' } }), {
            select: () => Promise.resolve({ data: null, error: { message: 'boom' } }),
          });
        }
        pendingInsert = rows.map((r) => ({ id: `${table}-new-${++seq}`, ...r }));
        tables[table].push(...pendingInsert);
        log.push({ table, op: 'insert', rows: pendingInsert });
        const result = { data: pendingInsert, error: null };
        return Object.assign(Promise.resolve(result), {
          select: () => Object.assign(Promise.resolve(result), { single: api.single }),
        });
      },
      delete() {
        return {
          eq: (col, val) => {
            log.push({ table, op: 'delete', col, val });
            tables[table] = tables[table].filter((r) => r[col] !== val);
            return Promise.resolve({ error: null });
          },
        };
      },
      then(resolve) {
        const data = tables[table].filter((r) => filters.every(([c, v]) => r[c] === v));
        return Promise.resolve({ data, error: null }).then(resolve);
      },
    };
    return api;
  };
  return { from, log, tables };
}

const source = {
  id: 'src',
  name: 'GP Invierno',
  public_slug: 'gp-invierno-1234',
  organizer: 'owner',
  status: 'closed',
  num_slots: 2,
  rounds: 2,
  laps_per_round: null,
  circuit_id: 'circ1',
  circuit_name: 'Pista A',
  club_id: 'club1',
  is_multi_stage: true,
  regulation_url: 'https://example.com/reg.pdf',
  regulation_file_path: 'comp/src/reg.pdf',
  registration_deadline: '2026-12-01T10:00:00Z',
  referee_access_token: 'secret',
  event_date: '2026-12-10',
  location: 'Club',
};

describe('competitionDuplicate', () => {
  it('nombre por defecto y fila nueva en borrador sin datos de la original', () => {
    expect(defaultCopyName('GP Invierno')).toBe('GP Invierno (copia)');
    const row = buildDuplicateCompetitionRow(source, { name: 'GP 2', organizer: 'me', publicSlug: 'gp-2-x' });
    expect(row).toMatchObject({
      name: 'GP 2',
      organizer: 'me',
      public_slug: 'gp-2-x',
      status: 'draft',
      num_slots: 2,
      rounds: 2,
      circuit_id: 'circ1',
      club_id: 'club1',
      is_multi_stage: true,
      regulation_url: 'https://example.com/reg.pdf',
      location: 'Club',
    });
    ['registration_deadline', 'referee_access_token', 'event_date', 'regulation_file_path', 'id'].forEach((k) =>
      expect(row).not.toHaveProperty(k),
    );
  });

  function seed() {
    return {
      competitions: [{ ...source }],
      competition_categories: [
        { id: 'cat1', competition_id: 'src', name: 'GT', regulation_file_path: 'x.pdf', regulation_file_name: 'x.pdf' },
      ],
      competition_rules: [
        { id: 'r1', competition_id: 'src', rule_type: 'per_round', points_structure: { 1: 10 }, category_id: null },
        { id: 'r2', competition_id: 'src', rule_type: 'final', points_structure: { 1: 5 }, category_id: 'cat1' },
      ],
      competition_round_stages: [
        { id: 's1', competition_id: 'src', round_number: 1, circuit_id: 'c1' },
        { id: 's2', competition_id: 'src', round_number: 2, circuit_id: 'c2' },
      ],
      competition_participants: [
        { id: 'p1', competition_id: 'src', driver_name: 'Ana', category_id: 'cat1', start_order: 1, signup_id: 'sg1' },
        { id: 'p2', competition_id: 'src', driver_name: 'Bea', category_id: null, start_order: 2 },
      ],
      competition_timings: [{ id: 't1', participant_id: 'p1' }],
    };
  }

  it('copia categorías, reglas (con categoría nueva) y tramos, sin pilotos por defecto', async () => {
    const client = memoryClient(seed());
    const { competition, copied } = await duplicateCompetition(client, source, {
      name: 'GP 2',
      organizer: 'me',
      publicSlug: 'gp-2-x',
    });
    expect(copied).toEqual({ categories: 1, rules: 2, stages: 2, participants: 0 });
    const newCat = client.tables.competition_categories.find((c) => c.competition_id === competition.id);
    expect(newCat).toMatchObject({ name: 'GT' });
    expect(newCat).not.toHaveProperty('regulation_file_path');
    const newRules = client.tables.competition_rules.filter((r) => r.competition_id === competition.id);
    expect(newRules.map((r) => r.category_id)).toEqual([null, newCat.id]);
    expect(client.tables.competition_round_stages.filter((s) => s.competition_id === competition.id)).toHaveLength(2);
    expect(client.tables.competition_participants.filter((p) => p.competition_id === competition.id)).toHaveLength(0);
    expect(client.tables.competition_timings).toHaveLength(1);
  });

  it('con include_participants copia la lista sin enlace a inscripciones', async () => {
    const client = memoryClient(seed());
    const { competition, copied } = await duplicateCompetition(client, source, {
      name: 'GP 2',
      organizer: 'me',
      publicSlug: 'gp-2-x',
      includeParticipants: true,
    });
    expect(copied.participants).toBe(2);
    const copiedP = client.tables.competition_participants.filter((p) => p.competition_id === competition.id);
    expect(copiedP.map((p) => p.driver_name)).toEqual(['Ana', 'Bea']);
    expect(copiedP[0]).not.toHaveProperty('signup_id');
    expect(copiedP[0].category_id).not.toBe('cat1');
  });

  it('si falla una tabla hija borra la copia a medias', async () => {
    const tables = seed();
    tables.__failOn = 'competition_rules';
    const client = memoryClient(tables);
    await expect(
      duplicateCompetition(client, source, { name: 'GP 2', organizer: 'me', publicSlug: 'gp-2-x' }),
    ).rejects.toThrow(/competition_rules/);
    expect(client.log.some((l) => l.table === 'competitions' && l.op === 'delete')).toBe(true);
    expect(client.tables.competitions.map((c) => c.id)).toEqual(['src']);
  });
});
