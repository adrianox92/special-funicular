const cases = require('../fixtures/start-grid-cases.json');
const { buildHeats, normalizeGrid, withStartGrid, parseStartGrid } = require('../../lib/competitionStartGrid');

describe('buildHeats', () => {
  test.each(cases.map((c) => [c.name, c]))('%s', (_, c) => {
    const heats = buildHeats(c.participants, c.lanes, normalizeGrid(c.grid));
    expect(heats.map((h) => h.map((s) => [s.id, s.lane]))).toEqual(c.heats);
  });
});

describe('withStartGrid', () => {
  const participants = [
    { id: 'b', start_order: 2 },
    { id: 'a', start_order: 1 },
    { id: 'c', start_order: 3 },
  ];

  test('con rotación, cada ronda avanza un carril', () => {
    const out = withStartGrid(
      { heat_mode: 'SIMULTANEOUS', num_lanes: 3, rounds: 3, lane_rotation: true },
      participants,
    );
    expect(out.map((p) => [p.id, p.start_heat, p.round_lanes])).toEqual([
      ['a', 1, [1, 2, 3]],
      ['b', 1, [2, 3, 1]],
      ['c', 1, [3, 1, 2]],
    ]);
  });

  test('sin rotación repite carril y usa los carriles del circuito', () => {
    const out = withStartGrid(
      { heat_mode: 'SIMULTANEOUS', rounds: 2, circuits: { num_lanes: 2 } },
      participants,
    );
    expect(out.map((p) => [p.start_heat, p.round_lanes])).toEqual([
      [1, [1, 1]],
      [1, [2, 2]],
      [2, [1, 1]],
    ]);
  });

  test('si no es simultánea solo ordena', () => {
    const out = withStartGrid({ heat_mode: 'RALLY', num_lanes: 4, rounds: 4 }, participants);
    expect(out.map((p) => p.id)).toEqual(['a', 'b', 'c']);
    expect(out.every((p) => p.start_heat === null && p.round_lanes === null)).toBe(true);
  });
});

describe('parseStartGrid', () => {
  const settings = { order_mode: 'qualifying', qualifying_order: 'slowest' };

  test('numera en el orden recibido', () => {
    const out = parseStartGrid(
      { settings, participants: [{ id: 'b', qualifying_time_ms: 8412 }, { id: 'a', start_lane: 2 }] },
      ['a', 'b'],
    );
    expect(out.grid).toMatchObject({ order_mode: 'qualifying', qualifying_order: 'slowest', lane_mode: 'order' });
    expect(out.rows).toEqual([
      { id: 'b', values: { start_order: 1, qualifying_time_ms: 8412, start_lane: null } },
      { id: 'a', values: { start_order: 2, qualifying_time_ms: null, start_lane: 2 } },
    ]);
  });

  test.each([
    ['sin ajustes', { participants: [{ id: 'a' }] }],
    ['modo desconocido', { settings: { order_mode: 'x' }, participants: [{ id: 'a' }] }],
    ['falta un piloto', { settings, participants: [] }],
    ['piloto de otra competición', { settings, participants: [{ id: 'z' }] }],
    ['piloto repetido', { settings, participants: [{ id: 'a' }, { id: 'a' }] }],
    ['tiempo negativo', { settings, participants: [{ id: 'a', qualifying_time_ms: -1 }] }],
    ['carril imposible', { settings, participants: [{ id: 'a', start_lane: 17 }] }],
  ])('rechaza: %s', (_, body) => {
    expect(parseStartGrid(body, ['a']).error).toBeTruthy();
  });
});
