/**
 * Ficha pública de piloto: respeta lo que el piloto decide mostrar.
 */
const mockTables = {};
const mockWrites = [];

function mockFrom(table) {
  const filters = [];
  const builder = {
    select: () => builder,
    upsert: (payload) => {
      mockWrites.push({ table, op: 'upsert', payload });
      return builder;
    },
    update: (payload) => {
      mockWrites.push({ table, op: 'update', payload });
      return builder;
    },
    order: () => builder,
    limit: () => builder,
    eq: (col, val) => {
      filters.push((r) => r[col] == val);
      return builder;
    },
    neq: (col, val) => {
      filters.push((r) => r[col] != val);
      return builder;
    },
    ilike: (col, val) => {
      filters.push((r) => String(r[col]).toLowerCase() === String(val).toLowerCase());
      return builder;
    },
    in: (col, vals) => {
      filters.push((r) => (vals || []).includes(r[col]));
      return builder;
    },
    rows: () => (mockTables[table] || []).filter((r) => filters.every((f) => f(r))),
    maybeSingle: () => Promise.resolve({ data: builder.rows()[0] || null, error: null }),
    single: () => Promise.resolve({ data: builder.rows()[0] || null, error: null }),
    then: (ok, ko) => Promise.resolve({ data: builder.rows(), error: null }).then(ok, ko),
  };
  return builder;
}

jest.mock('@supabase/supabase-js', () => {
  const { mockSupabase } = require('../mocks/supabase');
  return { createClient: jest.fn(() => mockSupabase) };
});

jest.mock('../../lib/supabaseClients', () => {
  const client = {
    from: (t) => mockFrom(t),
    auth: {
      getUser: jest.fn(() => Promise.resolve({ data: { user: { id: 'user-1' } }, error: null })),
    },
  };
  return {
    getAnonClient: jest.fn(() => client),
    getServiceClient: jest.fn(() => client),
    getServiceOrAnonClient: jest.fn(() => client),
    createUserScopedClient: jest.fn(() => client),
    createServerClient: jest.fn(() => client),
  };
});

const request = require('supertest');
const app = require('../../server');

const USER = 'user-1';

function seed({ sections = {}, defaults = {} } = {}) {
  Object.keys(mockTables).forEach((k) => delete mockTables[k]);
  Object.assign(mockTables, {
    pilot_public_profiles: [
      {
        user_id: USER,
        slug: 'adrian',
        enabled: true,
        display_name: 'Adrian',
        bio: 'Piloto de GT',
        location: 'Madrid',
        featured_vehicle_id: 'v-hidden',
        sections,
        vehicles_default_visible: true,
        vehicles_default_show_timings: true,
        hidden_competition_ids: ['comp-hidden'],
        created_at: '2025-01-01T00:00:00Z',
        ...defaults,
      },
    ],
    vehicles: [
      { id: 'v-public', user_id: USER, model: 'Porsche 911', manufacturer: 'Slot.it', type: 'GT' },
      { id: 'v-no-times', user_id: USER, model: 'Audi R8', manufacturer: 'Ninco', type: 'GT' },
      { id: 'v-hidden', user_id: USER, model: 'Prototipo secreto', manufacturer: 'NSR', type: 'LMP' },
    ],
    pilot_public_profile_vehicles: [
      { vehicle_id: 'v-no-times', user_id: USER, visible: true, show_timings: false },
      { vehicle_id: 'v-hidden', user_id: USER, visible: false, show_timings: true },
    ],
    vehicle_images: [],
    slot_catalog_items: [],
    vehicle_timings: [
      { id: 't1', vehicle_id: 'v-public', circuit_id: 'c1', best_lap_time: '00:08.500', best_lap_timestamp: 8.5, supply_voltage_volts: 12, circuits: { id: 'c1', name: 'Club' } },
      { id: 't2', vehicle_id: 'v-no-times', circuit_id: 'c1', best_lap_time: '00:08.100', best_lap_timestamp: 8.1, circuits: { id: 'c1', name: 'Club' } },
      { id: 't3', vehicle_id: 'v-hidden', circuit_id: 'c2', best_lap_time: '00:07.000', best_lap_timestamp: 7, circuits: { id: 'c2', name: 'Secreto' } },
    ],
    competitions: [],
    competition_participants: [
      {
        id: 'p1',
        registered_by: USER,
        vehicle_id: 'v-public',
        competition_id: 'comp-1',
        competitions: { id: 'comp-1', name: 'Copa Invierno', status: 'published', public_slug: 'copa' },
      },
      {
        id: 'p2',
        registered_by: USER,
        vehicle_id: 'v-public',
        competition_id: 'comp-hidden',
        competitions: { id: 'comp-hidden', name: 'Oculta', status: 'published' },
      },
    ],
    competition_signups: [
      {
        id: 's1',
        vehicle_id: 'v-hidden',
        is_waitlist: true,
        competition_id: 'comp-2',
        competitions: { id: 'comp-2', name: 'Resistencia', status: 'published' },
      },
    ],
    club_events: [{ competition_id: 'comp-2', event_date: '2999-01-10', start_time: '10:00' }],
    club_members: [{ user_id: USER, role: 'member', clubs: { id: 'club-1', name: 'Slot Madrid', slug: 'slot-madrid', city: 'Madrid' } }],
  });
}

describe('GET /api/public/pilot/:slug (visibilidad)', () => {
  test('oculta vehículos marcados y sus tiempos', async () => {
    seed();
    const res = await request(app).get('/api/public/pilot/adrian');
    expect(res.status).toBe(200);

    const ids = res.body.vehicles.map((v) => v.id);
    expect(ids).toEqual(['v-public', 'v-no-times']);
    expect(JSON.stringify(res.body)).not.toContain('Prototipo secreto');
    expect(JSON.stringify(res.body)).not.toContain('Secreto');

    // El mejor tiempo del Audi (oculto) no cuenta; gana el Porsche.
    expect(res.body.best_times_by_circuit).toHaveLength(1);
    expect(res.body.best_times_by_circuit[0]).toMatchObject({ vehicle_id: 'v-public', best_lap_time: '00:08.500' });

    const audi = res.body.vehicles.find((v) => v.id === 'v-no-times');
    expect(audi.show_timings).toBe(false);
    expect(audi.best_laps).toEqual([]);
    const porsche = res.body.vehicles.find((v) => v.id === 'v-public');
    expect(porsche.best_laps[0]).toMatchObject({ circuit_name: 'Club', best_lap_time: '00:08.500' });

    // El destacado está oculto, así que no se expone.
    expect(res.body.featured_vehicle_id).toBeNull();
    expect(res.body.bio).toBe('Piloto de GT');
  });

  test('próximas competiciones: respeta las ocultas y no nombra coches ocultos', async () => {
    seed();
    const res = await request(app).get('/api/public/pilot/adrian');
    const names = res.body.upcoming_competitions.map((c) => c.name);
    expect(names).toEqual(['Resistencia', 'Copa Invierno']);
    const resistencia = res.body.upcoming_competitions[0];
    expect(resistencia).toMatchObject({ role: 'waitlist', event_date: '2999-01-10', vehicle_label: null });
    expect(res.body.upcoming_competitions[1].vehicle_label).toBe('Slot.it Porsche 911');
    expect(res.body.clubs).toEqual([
      { id: 'club-1', name: 'Slot Madrid', slug: 'slot-madrid', city: 'Madrid', role: 'member' },
    ]);
  });

  test('secciones desactivadas no devuelven datos', async () => {
    seed({ sections: { collection: false, best_times: false, upcoming_competitions: false, clubs: false, voltage: false } });
    const res = await request(app).get('/api/public/pilot/adrian');
    expect(res.body.vehicles).toEqual([]);
    expect(res.body.vehicles_count).toBe(2);
    expect(res.body.best_times_by_circuit).toEqual([]);
    expect(res.body.upcoming_competitions).toEqual([]);
    expect(res.body.clubs).toEqual([]);
    expect(res.body.sections.collection).toBe(false);
  });

  test('con vehículos ocultos por defecto, solo salen los marcados', async () => {
    seed({ defaults: { vehicles_default_visible: false } });
    const res = await request(app).get('/api/public/pilot/adrian');
    expect(res.body.vehicles.map((v) => v.id)).toEqual(['v-no-times']);
  });

  test('comparativa desactivada responde 404', async () => {
    seed({ sections: { compare: false } });
    mockTables.pilot_public_profiles.push({ user_id: 'user-2', slug: 'otro', enabled: true, sections: {} });
    const res = await request(app).get('/api/public/pilot/adrian/compare/otro');
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('COMPARE_DISABLED');
  });

  test('comparativa solo usa tiempos visibles', async () => {
    seed();
    mockTables.pilot_public_profiles.push({ user_id: 'user-2', slug: 'otro', enabled: true, sections: {} });
    mockTables.vehicles.push({ id: 'v-rival', user_id: 'user-2', model: 'X' });
    mockTables.vehicle_timings.push(
      { id: 't9', vehicle_id: 'v-rival', circuit_id: 'c1', best_lap_time: '00:08.300', best_lap_timestamp: 8.3, circuits: { name: 'Club' } },
      { id: 't10', vehicle_id: 'v-rival', circuit_id: 'c2', best_lap_time: '00:07.500', best_lap_timestamp: 7.5, circuits: { name: 'Secreto' } },
    );
    const res = await request(app).get('/api/public/pilot/adrian/compare/otro');
    expect(res.status).toBe(200);
    expect(res.body.circuits).toHaveLength(1);
    expect(res.body.circuits[0]).toMatchObject({ circuit_name: 'Club', leader: 'b' });
  });
});

describe('/api/pilot-profile (ajustes)', () => {
  beforeEach(() => {
    seed();
    mockWrites.length = 0;
  });

  test('GET devuelve secciones resueltas y valores por defecto', async () => {
    const res = await request(app).get('/api/pilot-profile').set('Authorization', 'Bearer tok');
    expect(res.status).toBe(200);
    expect(res.body.sections.palmares).toBe(true);
    expect(res.body.hidden_competition_ids).toEqual(['comp-hidden']);
    expect(res.body.bio).toBe('Piloto de GT');
  });

  test('GET /vehicles lista el garaje con su visibilidad', async () => {
    const res = await request(app).get('/api/pilot-profile/vehicles').set('Authorization', 'Bearer tok');
    expect(res.status).toBe(200);
    const byId = Object.fromEntries(res.body.vehicles.map((v) => [v.id, v]));
    expect(byId['v-public']).toMatchObject({ visible: true, show_timings: true, timings_count: 1 });
    expect(byId['v-no-times']).toMatchObject({ visible: true, show_timings: false });
    expect(byId['v-hidden']).toMatchObject({ visible: false, show_timings: false });
  });

  test('PUT /vehicles ignora coches de otros usuarios', async () => {
    const res = await request(app)
      .put('/api/pilot-profile/vehicles')
      .set('Authorization', 'Bearer tok')
      .send({
        vehicles: [
          { vehicle_id: 'v-public', visible: false, show_timings: true },
          { vehicle_id: 'ajeno', visible: true },
        ],
      });
    expect(res.status).toBe(200);
    expect(res.body.updated).toBe(1);
    const upsert = mockWrites.find((w) => w.op === 'upsert');
    expect(upsert.payload).toEqual([
      expect.objectContaining({ vehicle_id: 'v-public', user_id: 'user-1', visible: false, show_timings: false }),
    ]);
  });

  test('GET /competitions marca las ocultas', async () => {
    const res = await request(app).get('/api/pilot-profile/competitions').set('Authorization', 'Bearer tok');
    expect(res.status).toBe(200);
    const hidden = res.body.competitions.find((c) => c.id === 'comp-hidden');
    expect(hidden.hidden).toBe(true);
    expect(res.body.competitions).toHaveLength(3);
  });

  test('PATCH rechaza un destacado que no es del usuario', async () => {
    const res = await request(app)
      .patch('/api/pilot-profile')
      .set('Authorization', 'Bearer tok')
      .send({ featured_vehicle_id: 'ajeno' });
    expect(res.status).toBe(400);
  });

  test('PATCH guarda secciones mezcladas y textos recortados', async () => {
    const res = await request(app)
      .patch('/api/pilot-profile')
      .set('Authorization', 'Bearer tok')
      .send({ sections: { palmares: false, inventado: true }, bio: '  Hola  ', location: '' });
    expect(res.status).toBe(200);
    const upd = mockWrites.find((w) => w.table === 'pilot_public_profiles' && w.op === 'update');
    expect(upd.payload.sections.palmares).toBe(false);
    expect(upd.payload.sections.inventado).toBeUndefined();
    expect(upd.payload.bio).toBe('Hola');
    expect(upd.payload.location).toBeNull();
  });
});
