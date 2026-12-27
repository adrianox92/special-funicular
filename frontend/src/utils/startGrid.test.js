import cases from '../../../backend/__tests__/fixtures/start-grid-cases.json';
import {
  buildHeats, msToTime, normalizeGrid, sortByQualifying, sortWithinBlocks, timeToMs,
} from './startGrid';

const ids = (list) => list.map((p) => p.id).join('');

describe('buildHeats (mismos casos que el servidor)', () => {
  test.each(cases.map((c) => [c.name, c]))('%s', (_, c) => {
    const heats = buildHeats(c.participants, c.lanes, normalizeGrid(c.grid));
    expect(heats.map((h) => h.map((s) => [s.id, s.lane]))).toEqual(c.heats);
  });
});

describe('orden por clasificatoria', () => {
  const list = [
    { id: 'a', category_id: 'x', qualifying_time_ms: 9000 },
    { id: 'b', category_id: 'y', qualifying_time_ms: 8000 },
    { id: 'c', category_id: 'x' },
    { id: 'd', category_id: 'x', qualifying_time_ms: 8500 },
  ];

  test('normal e inverso, con los que no tienen tiempo como los más lentos', () => {
    expect(ids(sortByQualifying(list, 'fastest'))).toBe('bdac');
    expect(ids(sortByQualifying(list, 'slowest'))).toBe('cadb');
  });

  test('por categoría no mezcla los bloques', () => {
    expect(ids(sortWithinBlocks(list, true, (l) => sortByQualifying(l, 'fastest')))).toBe('dacb');
  });
});

test('tiempos en milisegundos ida y vuelta', () => {
  expect(timeToMs('01:08.412')).toBe(68412);
  expect(msToTime(68412)).toBe('01:08.412');
  expect(timeToMs('00:00.000')).toBeNull();
  expect(timeToMs('')).toBeNull();
  expect(msToTime(null)).toBe('');
});
