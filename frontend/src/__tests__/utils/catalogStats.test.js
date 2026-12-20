import {
  FALLBACK_CATALOG_STATS,
  catalogStatsI18nVars,
  formatCatalogCount,
  normalizeCatalogStats,
} from '../../utils/catalogStats';

jest.mock('../../lib/axios', () => ({ __esModule: true, default: { get: jest.fn() } }));

describe('catalogStats', () => {
  it('formatea con separador de miles según el idioma', () => {
    expect(formatCatalogCount(9600, 'es')).toBe('9.600');
    expect(formatCatalogCount(9600, 'de')).toBe('9.600');
    expect(formatCatalogCount(9600, 'en')).toBe('9,600');
    expect(formatCatalogCount(12300, 'it')).toBe('12.300');
    expect(formatCatalogCount(800, 'es')).toBe('800');
  });

  it('usa los valores de respaldo si faltan datos', () => {
    expect(normalizeCatalogStats(null)).toEqual(FALLBACK_CATALOG_STATS);
    expect(normalizeCatalogStats({ references: 0, images: 'x' })).toEqual(FALLBACK_CATALOG_STATS);
    expect(normalizeCatalogStats({ references: 9800, images: 7200 })).toEqual({
      references: 9800,
      images: 7200,
    });
  });

  it('genera las variables de interpolación', () => {
    expect(catalogStatsI18nVars({ references: 9800, images: 7200 }, 'en')).toEqual({
      refs: '9,800',
      images: '7,200',
    });
  });
});
