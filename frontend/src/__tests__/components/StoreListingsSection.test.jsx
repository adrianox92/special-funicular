import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import StoreListingsSection from '../../components/StoreListingsSection';
import api from '../../lib/axios';

jest.mock('../../lib/axios', () => ({
  __esModule: true,
  default: { get: jest.fn() },
}));

jest.mock('../../hooks/useLocale', () => ({
  useLocale: () => ({ locale: 'es', intlLocale: 'es-ES' }),
}));

jest.mock('react-i18next', () => {
  const catalog = jest.requireActual('../../i18n/locales/es/catalog.json');
  return {
    useTranslation: () => ({
      t: (key, vars = {}) =>
        String(key.split('.').reduce((acc, part) => acc?.[part], catalog) ?? key).replace(
          /\{\{(\w+)\}\}/g,
          (_, name) => vars[name] ?? '',
        ),
    }),
  };
});

const ITEM_ID = '11111111-1111-4111-8111-111111111111';

describe('StoreListingsSection', () => {
  beforeEach(() => {
    api.get.mockReset();
  });

  test('no pinta nada si no hay ofertas en stock', async () => {
    api.get.mockResolvedValue({ data: [] });
    const { container } = render(<StoreListingsSection catalogItemId={ITEM_ID} />);
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  test('agrupa por país, con logo o iniciales, y ordena por precio', async () => {
    api.get.mockResolvedValue({
      data: [
        { id: 'd', short_code: 'Dd1', price: 10, currency: 'EUR', shop_name: 'Sin País' },
        {
          id: 'b',
          short_code: 'Zy8mN2q',
          price: 39,
          currency: 'GBP',
          shop_name: 'Pit Lane',
          country_code: 'GB',
        },
        {
          id: 'c',
          short_code: 'Cc1',
          price: 55,
          currency: 'EUR',
          shop_name: 'Slot Sur',
          is_brand_store: true,
          country_code: 'ES',
        },
        {
          id: 'a',
          short_code: 'Ab3kX9p',
          price: 42.5,
          previous_price: 50,
          currency: 'EUR',
          shop_name: 'Slot Norte',
          country_code: 'ES',
          logo_url: 'https://cdn.example/slot-norte.png',
        },
      ],
    });

    render(<StoreListingsSection catalogItemId={ITEM_ID} />);

    expect(await screen.findByRole('heading', { name: 'Dónde comprar' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      'España',
      'Reino Unido',
      'Otros países',
    ]);
    const spain = screen.getByRole('region', { name: 'España' });
    const rows = [...spain.querySelectorAll('li')];
    expect(rows.map((row) => row.querySelector('p').textContent)).toEqual(['Slot Norte', 'Slot Sur']);
    expect(rows[0].querySelector('img')).toHaveAttribute('src', 'https://cdn.example/slot-norte.png');
    expect(rows[1].querySelector('img')).toBeNull();
    expect(rows[1]).toHaveTextContent('SS');
    expect(rows[1]).toHaveTextContent('Tienda de la marca');
    expect(rows[0]).not.toHaveTextContent('Tienda de la marca');
    expect(rows[0]).toHaveTextContent('42,50');
    expect(rows[0]).not.toHaveTextContent('50,00');

    const link = screen.getByRole('link', { name: 'Ver Slot Norte en tienda' });
    expect(link.getAttribute('href')).toMatch(/\/go\/Ab3kX9p$/);
    expect(link).toHaveAttribute('rel', expect.stringContaining('sponsored'));
    expect(screen.getByText('Precio y disponibilidad sujetos a confirmación en tienda')).toBeInTheDocument();
  });

  test('marca la oferta que ya cumple el precio de Lo busco', async () => {
    api.get.mockResolvedValue({
      data: [
        {
          id: 'a',
          short_code: 'Ab3kX9p',
          price: 42.5,
          currency: 'EUR',
          shop_name: 'Slot Norte',
          country_code: 'ES',
        },
      ],
    });

    render(<StoreListingsSection catalogItemId={ITEM_ID} highlightOfferIds={['a']} />);

    const row = await screen.findByRole('listitem');
    expect(row).toHaveClass('ring-primary');
    expect(document.getElementById('catalog-store-listings')).toBe(row.closest('#catalog-store-listings'));
  });
});
