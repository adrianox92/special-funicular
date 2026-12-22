import { describeChange, periodRange } from './platformMetrics';

const NOW = new Date(2026, 11, 22, 10, 30);

describe('periodRange', () => {
  it('empieza a medianoche y acaba ahora', () => {
    expect(periodRange('7d', {}, NOW)).toEqual({ from: new Date(2026, 11, 16), to: NOW });
    expect(periodRange('90d', {}, NOW).from).toEqual(new Date(2026, 8, 23));
    expect(periodRange('12m', {}, NOW).from).toEqual(new Date(2026, 0, 1));
  });

  it('el último día personalizado entra entero, sin pasar de ahora', () => {
    expect(periodRange('custom', { from: '2026-12-01', to: '2026-12-07' }, NOW)).toEqual({
      from: new Date(2026, 11, 1),
      to: new Date(2026, 11, 8),
    });
    expect(periodRange('custom', { from: '2026-12-01', to: '2026-12-31' }, NOW).to).toEqual(NOW);
  });

  it('null si falta una fecha, están al revés o son futuras', () => {
    expect(periodRange('custom', { from: '2026-12-01', to: '' }, NOW)).toBeNull();
    expect(periodRange('custom', { from: '2026-12-08', to: '2026-12-01' }, NOW)).toBeNull();
    expect(periodRange('custom', { from: '2027-01-01', to: '2027-01-02' }, NOW)).toBeNull();
  });
});

describe('describeChange', () => {
  it.each([
    [{ current: 30, previous: 20 }, 1, '+50 %'],
    [{ current: 15, previous: 20 }, -1, '−25 %'],
    [{ current: 5, previous: 2 }, 1, '+3'],
    [{ current: 4, previous: 4 }, 0, 'Igual'],
    [undefined, 0, 'Igual'],
  ])('%j', (values, direction, text) => {
    expect(describeChange(values)).toEqual({ direction, text });
  });
});
