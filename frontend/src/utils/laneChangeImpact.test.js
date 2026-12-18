import { computeLaneChangeImpact, diffSetupSnapshots } from './setupIntelligence';

const snap = (pinionTeeth, motorRpm = 25000) => JSON.stringify([
  { id: 1, component_type: 'pinion', element: 'Sloting', teeth: pinionTeeth },
  { id: 2, component_type: 'motor', element: 'NSR King', rpm: motorRpm },
]);

describe('computeLaneChangeImpact', () => {
  const timings = [
    { id: 'a', timing_date: '2026-01-01', circuit_id: 'c1', circuit: 'Club', lane: '1', setup_snapshot: snap(11), best_lap_timestamp: 8.5 },
    { id: 'b', timing_date: '2026-01-02', circuit_id: 'c1', circuit: 'Club', lane: '1', setup_snapshot: snap(11), best_lap_timestamp: 8.4 },
    { id: 'c', timing_date: '2026-01-05', circuit_id: 'c1', circuit: 'Club', lane: '1', setup_snapshot: snap(12), best_lap_timestamp: 8.2 },
    { id: 'd', timing_date: '2026-01-08', circuit_id: 'c1', circuit: 'Club', lane: '1', setup_snapshot: snap(12, 30000), best_lap_timestamp: 8.3 },
    // Otro carril: el cambio no se mezcla con el carril 1
    { id: 'e', timing_date: '2026-01-03', circuit_id: 'c1', circuit: 'Club', lane: '2', setup_snapshot: snap(11), best_lap_timestamp: 9.0 },
    { id: 'f', timing_date: '2026-01-06', circuit_id: 'c1', circuit: 'Club', lane: '2', setup_snapshot: snap(12), best_lap_timestamp: 9.01 },
    // Otro circuito con un solo reglaje
    { id: 'g', timing_date: '2026-01-04', circuit_id: 'c2', circuit: 'Casa', lane: '1', setup_snapshot: snap(11), best_lap_timestamp: 6.0 },
    // Ignorados: sin carril / sin snapshot
    { id: 'h', timing_date: '2026-01-04', circuit_id: 'c1', circuit: 'Club', lane: null, setup_snapshot: snap(12), best_lap_timestamp: 7.0 },
    { id: 'i', timing_date: '2026-01-04', circuit_id: 'c1', circuit: 'Club', lane: '1', setup_snapshot: null, best_lap_timestamp: 7.0 },
  ];

  const result = computeLaneChangeImpact(timings);
  const lane1 = result.find((r) => r.key === 'c1::1');
  const lane2 = result.find((r) => r.key === 'c1::2');
  const casa = result.find((r) => r.key === 'c2::1');

  it('agrupa por circuito y carril', () => {
    expect(result.map((r) => r.key)).toEqual(['c2::1', 'c1::1', 'c1::2']);
    expect(lane1.sessionCount).toBe(4);
  });

  it('compara la mejor vuelta de cada tanda con la anterior', () => {
    expect(lane1.changes).toHaveLength(2);
    const [first, second] = lane1.changes;
    expect(first.beforeSec).toBe(8.4);
    expect(first.afterSec).toBe(8.2);
    expect(first.direction).toBe('improved');
    expect(first.diffs.map((d) => d.component_type)).toEqual(['pinion']);
    expect(second.direction).toBe('worsened');
    expect(second.diffs.map((d) => d.component_type)).toEqual(['motor']);
    expect(lane1.bestChange).toBe(first);
  });

  it('marca como neutro un cambio por debajo del umbral', () => {
    expect(lane2.changes[0].direction).toBe('neutral');
    expect(lane2.bestChange).toBeNull();
  });

  it('no inventa cambios en un carril con un solo reglaje', () => {
    expect(casa.changes).toHaveLength(0);
  });
});

describe('diffSetupSnapshots', () => {
  it('ignora campos que no son de reglaje (id, created_at)', () => {
    const a = [{ id: 1, component_type: 'tyre', element: 'X', created_at: '1' }];
    const b = [{ id: 9, component_type: 'tyre', element: 'X', created_at: '2' }];
    expect(diffSetupSnapshots(a, b)).toEqual([]);
  });

  it('detecta componentes añadidos', () => {
    const a = [{ component_type: 'tyre', element: 'X' }];
    const b = [{ component_type: 'tyre', element: 'X' }, { component_type: 'guide', element: 'G' }];
    expect(diffSetupSnapshots(a, b)).toEqual([{ component_type: 'guide', before: [], after: [{ element: 'G' }] }]);
  });
});

describe('summarizeSetupChange', () => {
  // eslint-disable-next-line global-require
  const { summarizeSetupChange } = require('./setupIntelligence');

  it('muestra solo lo añadido y separa las piezas que cambian de categoría', () => {
    const before = [
      { component_type: 'front_rim', element: 'Zero Grip' },
      { component_type: 'front_wheel', element: 'Urano' },
      { component_type: 'other', element: 'Alerón' },
    ];
    const after = [
      { component_type: 'front_rim', element: 'Urano' },
      { component_type: 'front_wheel', element: 'Zero Grip' },
      { component_type: 'other', element: 'Alerón' },
      { component_type: 'other', element: 'Correa' },
    ];
    const { items, moved } = summarizeSetupChange(before, after);
    expect(items).toEqual([{ kind: 'added', component_type: 'other', to: { element: 'Correa' } }]);
    expect(moved).toHaveLength(2);
  });

  it('empareja una sustitución dentro del mismo tipo', () => {
    const { items } = summarizeSetupChange(
      [{ component_type: 'pinion', element: 'Sloting', teeth: 11 }],
      [{ component_type: 'pinion', element: 'Sloting', teeth: 12 }],
    );
    expect(items).toEqual([{
      kind: 'replaced',
      component_type: 'pinion',
      from: { element: 'Sloting', teeth: 11 },
      to: { element: 'Sloting', teeth: 12 },
    }]);
  });
});

describe('groupLaneImpactByCircuit', () => {
  // eslint-disable-next-line global-require
  const { groupLaneImpactByCircuit } = require('./setupIntelligence');

  it('junta los carriles que comparten el mismo cambio', () => {
    const s = (t) => JSON.stringify([{ component_type: 'pinion', element: 'S', teeth: t }]);
    const timings = [
      { id: 1, timing_date: '2026-03-20', circuit_id: 'c', circuit: 'Pedreña', lane: '1', setup_snapshot: s(11), best_lap_timestamp: 11.7 },
      { id: 2, timing_date: '2026-03-20', circuit_id: 'c', circuit: 'Pedreña', lane: '2', setup_snapshot: s(11), best_lap_timestamp: 11.6 },
      { id: 3, timing_date: '2026-03-26', circuit_id: 'c', circuit: 'Pedreña', lane: '1', setup_snapshot: s(12), best_lap_timestamp: 11.2 },
      { id: 4, timing_date: '2026-03-26', circuit_id: 'c', circuit: 'Pedreña', lane: '2', setup_snapshot: s(12), best_lap_timestamp: 11.25 },
    ];
    const [circuit] = groupLaneImpactByCircuit(computeLaneChangeImpact(timings));
    expect(circuit.events).toHaveLength(1);
    expect(circuit.events[0].results.map((r) => r.lane)).toEqual(['1', '2']);
    expect(circuit.best.result.lane).toBe('1');
  });
});
