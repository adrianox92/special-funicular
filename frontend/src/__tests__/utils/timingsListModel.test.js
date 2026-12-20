import {
  parseTimeSeconds,
  formatLapTime,
  findPersonalBestIds,
  filterByPeriod,
  buildCircuitSections,
  groupSessionsByDay,
  computeTimingsKpis,
} from '../../utils/timingsListModel';

const base = { vehicle_id: 'v1', vehicle_manufacturer: 'Slot.it', vehicle_model: 'Lancia LC2', circuit_id: 'c1', circuit: 'Club', lane: '2', laps: 20 };
const t = (id, best, date, extra = {}) => ({ ...base, id, best_lap_time: best, total_time: '01:58.000', timing_date: date, ...extra });

describe('timingsListModel', () => {
  test('parse y formato de tiempos', () => {
    expect(parseTimeSeconds('00:05.812')).toBeCloseTo(5.812);
    expect(parseTimeSeconds('01:58.402')).toBeCloseTo(118.402);
    expect(parseTimeSeconds('')).toBeNull();
    expect(formatLapTime('00:05.812')).toBe('5.812');
    expect(formatLapTime('01:02.005')).toBe('1:02.005');
    expect(formatLapTime(null)).toBe('—');
  });

  test('agrupa por coche, circuito, carril y vueltas; posición por circuito', () => {
    const timings = [
      t(1, '00:05.900', '2026-12-01T10:00:00Z'),
      t(2, '00:05.812', '2026-12-10T10:00:00Z'),
      t(3, '00:05.840', '2026-12-05T10:00:00Z', { laps: 10 }),
      t(4, '00:06.000', '2026-12-06T10:00:00Z', { vehicle_id: 'v2', lane: '1' }),
      t(5, '00:07.000', '2026-11-01T10:00:00Z', { circuit_id: 'c2', circuit: 'Casa' }),
    ];
    const sections = buildCircuitSections(timings);
    expect(sections.map((s) => s.name)).toEqual(['Club', 'Casa']);
    const club = sections[0];
    expect(club.combos).toHaveLength(3);
    expect(club.combos.map((c) => [c.position, c.best.id])).toEqual([[1, 2], [2, 3], [3, 4]]);
    expect(club.combos[0].sessions.map((s) => s.id)).toEqual([2, 1]);
    expect(club.combos[0].trend).toBeCloseTo(-0.088);
    expect(club.combos[1].gapToLeader).toBeCloseTo(0.028);
    expect(club.lanes).toEqual(['1', '2']);
  });

  test('récords personales: solo cuando mejora la combinación', () => {
    const ids = findPersonalBestIds([
      t(1, '00:05.900', '2026-12-01'),
      t(2, '00:05.950', '2026-12-02'),
      t(3, '00:05.800', '2026-12-03'),
      t(4, '00:06.100', '2026-12-04', { laps: 10 }),
    ]);
    expect([...ids]).toEqual([3]);
  });

  test('periodo, días e indicadores', () => {
    const now = new Date('2026-12-20T12:00:00Z');
    const timings = [
      t(1, '00:05.900', '2026-12-18T19:00:00Z'),
      t(2, '00:05.800', '2026-12-18T20:00:00Z'),
      t(3, '00:06.000', '2026-11-10T20:00:00Z', { vehicle_id: 'v2' }),
    ];
    expect(filterByPeriod(timings, '30', now).map((x) => x.id)).toEqual([1, 2]);
    expect(filterByPeriod(timings, 'all', now)).toHaveLength(3);
    expect(groupSessionsByDay(timings).map((d) => d.day)).toEqual(['2026-12-18', '2026-11-10']);
    const k = computeTimingsKpis(timings, now);
    expect(k.sessions30).toBe(2);
    expect(k.sessionsDelta).toBe(1);
    expect(k.records30).toBe(1);
    expect(k.lastRecord.id).toBe(2);
    expect(k.vehicles30).toBe(1);
    expect(k.vehiclesTotal).toBe(2);
    expect(k.lastSessionDaysAgo).toBe(2);
    expect(k.lastDaySessions).toBe(2);
  });
});
