import { migrateLegacyQueryToPath, parseCatalogPath } from '../../utils/catalogPath';

const migrate = (qs) => migrateLegacyQueryToPath(new URLSearchParams(qs));

describe('catalogPath', () => {
  test('?manufacturer= antiguo pasa al slug de la marca', () => {
    expect(migrate('manufacturer=N.S.R.').path).toBe('/catalogo/n-s-r');
    expect(migrate('manufacturer=Slot.it').path).toBe('/catalogo/slot-it');
    expect(migrate('manufacturer=Avant%20Slot&year=2024').path).toBe('/catalogo/avant-slot/2024');
  });

  test('?vehicle_type= antiguo con acento o espacio usa el slug del filtro', () => {
    expect(migrate('vehicle_type=F%C3%B3rmula').path).toBe('/catalogo/formula');
    expect(migrate('vehicle_type=Stock%20Car').path).toBe('/catalogo/stock-car');
  });

  test('sin parámetros antiguos no migra', () => {
    expect(migrate('q=abarth&sort=newest')).toBeNull();
  });

  test('la URL con el nombre sin convertir filtra por la marca correcta', () => {
    expect(parseCatalogPath(['n.s.r.', 'rally']).manufacturerSlug).toBe('n-s-r');
    expect(parseCatalogPath(['n-s-r']).manufacturerSlug).toBe('n-s-r');
  });
});
