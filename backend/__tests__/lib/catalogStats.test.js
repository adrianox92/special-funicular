'use strict';

const {
  fetchCatalogStats,
  clearCatalogStatsCache,
  floorToHundred,
  CATALOG_STATS_TTL_MS,
} = require('../../lib/catalogStats');

function fakeSupabase({ total, withImage, error = null }) {
  const from = jest.fn(() => {
    const filters = [];
    const result = () => ({
      count: filters.length ? withImage : total,
      error,
    });
    const q = {
      select: jest.fn(() => q),
      not: jest.fn((...args) => {
        filters.push(['not', ...args]);
        return q;
      }),
      neq: jest.fn((...args) => {
        filters.push(['neq', ...args]);
        return q;
      }),
      then: (resolve, reject) => Promise.resolve(result()).then(resolve, reject),
    };
    return q;
  });
  return { from };
}

describe('floorToHundred', () => {
  it('redondea hacia abajo a la centena', () => {
    expect(floorToHundred(9687)).toBe(9600);
    expect(floorToHundred(7000)).toBe(7000);
    expect(floorToHundred(7099)).toBe(7000);
    expect(floorToHundred(99)).toBe(0);
  });

  it('devuelve 0 con valores no válidos', () => {
    expect(floorToHundred(null)).toBe(0);
    expect(floorToHundred(undefined)).toBe(0);
    expect(floorToHundred('abc')).toBe(0);
    expect(floorToHundred(-5)).toBe(0);
  });
});

describe('fetchCatalogStats', () => {
  beforeEach(() => clearCatalogStatsCache());

  it('cuenta referencias y referencias con imagen, redondeadas', async () => {
    const supabase = fakeSupabase({ total: 9687, withImage: 7154 });
    await expect(fetchCatalogStats(supabase)).resolves.toEqual({ references: 9600, images: 7100 });
    expect(supabase.from).toHaveBeenCalledTimes(2);
    expect(supabase.from).toHaveBeenCalledWith('slot_catalog_items_with_ratings');
  });

  it('usa la caché dentro del TTL y vuelve a contar al caducar', async () => {
    const supabase = fakeSupabase({ total: 9687, withImage: 7154 });
    await fetchCatalogStats(supabase, { now: 1000 });
    await fetchCatalogStats(supabase, { now: 1000 + CATALOG_STATS_TTL_MS - 1 });
    expect(supabase.from).toHaveBeenCalledTimes(2);
    await fetchCatalogStats(supabase, { now: 1000 + CATALOG_STATS_TTL_MS });
    expect(supabase.from).toHaveBeenCalledTimes(4);
  });

  it('propaga el error de Supabase', async () => {
    const supabase = fakeSupabase({ total: null, withImage: null, error: { message: 'boom' } });
    await expect(fetchCatalogStats(supabase)).rejects.toThrow('boom');
  });
});
