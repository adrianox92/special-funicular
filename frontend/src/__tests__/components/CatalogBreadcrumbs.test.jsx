import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import CatalogBreadcrumbs from '../../components/CatalogBreadcrumbs';

let mockLocale = 'es';

jest.mock('../../hooks/useLocale', () => ({
  useLocale: () => ({ locale: mockLocale }),
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key) => key }),
}));

const item = {
  id: 'f74dddd7-1013-4f0f-ab3a-45fd18af64d2',
  manufacturer: 'N.S.R.',
  manufacturer_slug: 'n-s-r',
  model_name: 'Abarth 500 Repsol Orange n.500',
};

function renderCrumbs(props) {
  render(
    <MemoryRouter>
      <CatalogBreadcrumbs item={{ ...item, ...props }} />
    </MemoryRouter>,
  );
  return screen.getAllByRole('link').map((a) => a.getAttribute('href'));
}

describe('CatalogBreadcrumbs', () => {
  beforeEach(() => {
    mockLocale = 'es';
  });

  test('la marca enlaza al mismo listado que el filtro', () => {
    expect(renderCrumbs()).toEqual(['/', '/catalogo', '/catalogo/n-s-r']);
    expect(screen.getByText(item.model_name)).toHaveAttribute('aria-current', 'page');
  });

  test('conserva el idioma en todos los enlaces', () => {
    mockLocale = 'de';
    expect(renderCrumbs()).toEqual(['/de', '/de/katalog', '/de/katalog/n-s-r']);
  });

  test('usa el slug de BD aunque no coincida con el nombre', () => {
    expect(renderCrumbs({ manufacturer_slug: 'n-s-r-2' })).toContain('/catalogo/n-s-r-2');
  });

  test('sin slug lo calcula del nombre', () => {
    expect(renderCrumbs({ manufacturer_slug: null })).toContain('/catalogo/n-s-r');
  });

  test('sin marca no pinta el enlace', () => {
    expect(renderCrumbs({ manufacturer: null, manufacturer_slug: null })).toEqual(['/', '/catalogo']);
  });
});
