import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const mockEmblaCalls = [];

jest.mock('embla-carousel-react', () => ({
  __esModule: true,
  default: (opts) => {
    mockEmblaCalls.push(opts);
    return [
      () => {},
      {
        canScrollPrev: () => false,
        canScrollNext: () => true,
        scrollPrev: jest.fn(),
        scrollNext: jest.fn(),
        on: jest.fn(),
        off: jest.fn(),
      },
    ];
  },
}));

jest.mock('../../hooks/useLocale', () => ({
  useLocale: () => ({ locale: 'es' }),
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key) =>
      ({
        'list.latestTitle': 'Últimas referencias añadidas',
        'list.latestAria': 'Carrusel de últimas referencias añadidas',
        'list.noImage': 'Sin imagen',
        'list.badgeDiscontinued': 'Descatalogado',
        'list.badgeUpcoming': 'Próximo lanzamiento',
      })[key] ?? key,
  }),
}));

import CatalogBrandLatestItems from '../../components/CatalogBrandLatestItems';

function row(n, extra = {}) {
  const id = n < 10
    ? `00000000-0000-4000-8000-00000000000${n}`
    : `00000000-0000-4000-8000-0000000000${n}`;
  return {
    id,
    reference: `R${n}`,
    manufacturer: 'Avant Slot',
    model_name: 'Porsche 911 GT3',
    vehicle_type: 'GT',
    image_url: `https://cdn.example/${n}.jpg`,
    rating_avg: 4.2,
    rating_count: 3,
    ...extra,
  };
}

function installMatchMedia(matches) {
  window.matchMedia = jest.fn().mockImplementation((query) => ({
    matches,
    media: query,
    onchange: null,
    addListener: jest.fn(),
    removeListener: jest.fn(),
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    dispatchEvent: jest.fn(),
  }));
}

function renderBlock(items) {
  return render(
    <MemoryRouter>
      <CatalogBrandLatestItems items={items} />
    </MemoryRouter>,
  );
}

describe('CatalogBrandLatestItems', () => {
  beforeEach(() => {
    mockEmblaCalls.length = 0;
    installMatchMedia(true);
  });

  test('no pinta la sección si no hay fichas', () => {
    const { rerender } = renderBlock([]);
    expect(screen.queryByRole('heading', { name: 'Últimas referencias añadidas' })).not.toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <CatalogBrandLatestItems items={[null, { reference: 'X' }]} />
      </MemoryRouter>,
    );
    expect(screen.queryByRole('heading', { name: 'Últimas referencias añadidas' })).not.toBeInTheDocument();
  });

  test('en escritorio muestra rejilla de 4 columnas y como mucho 8 fichas', () => {
    renderBlock([row(1), row(2), row(3), row(4), row(5), row(6), row(7), row(8), row(9)]);
    const grid = screen.getByTestId('catalog-latest-grid');
    expect(grid).toHaveClass('grid-cols-4');
    expect(screen.getAllByRole('link')).toHaveLength(8);
    expect(screen.queryByRole('link', { name: /R9/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Carrusel de últimas referencias añadidas' })).not.toBeInTheDocument();
    expect(mockEmblaCalls).toHaveLength(0);

    const link = screen.getByRole('link', { name: /R1/ });
    expect(link).toHaveAttribute(
      'href',
      '/catalogo/00000000-0000-4000-8000-000000000001/porsche-911-gt3',
    );
    expect(link).toHaveTextContent('Avant Slot');
  });

  test('en móvil muestra un carrusel sin loop', () => {
    installMatchMedia(false);
    renderBlock([row(1)]);

    expect(screen.queryByTestId('catalog-latest-grid')).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Carrusel de últimas referencias añadidas' })).toBeInTheDocument();
    expect(mockEmblaCalls.at(-1)).toEqual(expect.objectContaining({ loop: false }));

    const prev = screen.getByRole('button', { name: /previous slide/i });
    const next = screen.getByRole('button', { name: /next slide/i });
    expect(prev.className).toContain('left-2');
    expect(next.className).toContain('right-2');
  });
});
