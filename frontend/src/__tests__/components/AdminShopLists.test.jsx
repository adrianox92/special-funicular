import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import MetricsShopClicksTab from '../../components/admin/metrics/MetricsShopClicksTab';
import AdminShopOffers from '../../components/AdminShopOffers';
import api from '../../lib/axios';

jest.mock('../../lib/axios', () => ({
  __esModule: true,
  default: { get: jest.fn(), patch: jest.fn() },
}));
jest.mock('../../components/CatalogBrandSelect', () => ({
  __esModule: true,
  default: ({ id, onChange }) => (
    <button type="button" data-testid={id} onClick={() => onChange('brand-1')}>Marca</button>
  ),
}));

const offer = (n) => ({
  id: `o${n}`, catalog_item_id: `i${n}`, reference: `REF${n}`, model_name: 'Coche', price: 10, in_stock: true, product_url: 'https://x.example',
});
const callsTo = (url) => api.get.mock.calls.filter(([u]) => u === url).map(([, cfg]) => cfg.params);

beforeAll(() => {
  window.matchMedia = window.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});

beforeEach(() => {
  api.get.mockReset();
  api.patch.mockReset();
});

describe('AdminShopOffers', () => {
  const url = '/store-listings/admin/offers';
  const setup = () => render(
    <MemoryRouter><AdminShopOffers shopId="shop-1" version={0} /></MemoryRouter>,
  );

  test('cambia de página y vuelve a la primera al filtrar', async () => {
    api.get.mockImplementation(async (_, { params }) => ({
      data: { offers: [offer(params.page)], page: params.page, total: 60, total_pages: 3 },
    }));
    setup();
    expect(await screen.findByText('REF1')).toBeInTheDocument();
    expect(screen.getByText('60 ofertas')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '3' }));
    expect(await screen.findByText('REF3')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Filtrar por referencia'), { target: { value: ' e20 ' } });
    await waitFor(() => expect(callsTo(url).pop()).toEqual({
      shop_id: 'shop-1', stock: 'in', reference: 'e20', page: 1,
    }));
    fireEvent.click(screen.getByTestId('shop-offers-brand'));
    await waitFor(() => expect(callsTo(url).pop()).toMatchObject({ brand_id: 'brand-1', reference: 'e20', page: 1 }));
  });

  test('al desactivar la única oferta de la última página retrocede una', async () => {
    api.get.mockImplementation(async (_, { params }) => ({
      data: { offers: [offer(params.page)], page: params.page, total: 26, total_pages: 2 },
    }));
    api.patch.mockResolvedValue({ data: {} });
    setup();
    await screen.findByText('REF1');
    fireEvent.click(screen.getByRole('button', { name: '2' }));
    await screen.findByText('REF2');
    fireEvent.click(screen.getByRole('button', { name: 'Desactivar' }));
    await waitFor(() => expect(callsTo(url).pop().page).toBe(1));
  });
});

describe('MetricsShopClicksTab', () => {
  test('muestra totales y, en el detalle, quién ha pulsado', async () => {
    api.get.mockImplementation(async (url) => (url.endsWith('/log')
      ? {
        data: {
          clicks: [
            { id: 'c1', clicked_at: '2026-12-23T10:00:00Z', user: { id: 'u1', name: 'Ana', email: 'ana@example.com' }, shop_name: 'A' },
            { id: 'c2', clicked_at: '2026-12-23T09:00:00Z', user: null, shop_name: 'A' },
          ],
          page: 1, total: 2, total_pages: 1,
        },
      }
      : {
        data: {
          stats: [{ offer_id: 'o1', short_code: 'Ab3kX9p', click_count: 7, user_click_count: 2 }],
          shops: [], totals: { clicks: 7, user_clicks: 2, anonymous_clicks: 5, users: 1 },
          page: 1, total: 1, total_pages: 1,
        },
      }));
    render(<MetricsShopClicksTab range={{ from: new Date('2026-12-01T00:00:00Z'), to: new Date('2026-12-23T00:00:00Z') }} />);
    expect(await screen.findByText('/go/Ab3kX9p')).toBeInTheDocument();
    expect(screen.getByTestId('shop-click-totals')).toHaveTextContent('Usuarios distintos1');
    expect(callsTo('/store-listings/admin/clicks')[0]).toMatchObject({
      from: '2026-12-01T00:00:00.000Z', to: '2026-12-23T00:00:00.000Z', page: 1,
    });
    expect(callsTo('/store-listings/admin/clicks/log')).toHaveLength(0);

    const tab = screen.getByRole('tab', { name: 'Quién ha pulsado' });
    fireEvent.mouseDown(tab, { button: 0 });
    fireEvent.click(tab);
    expect(await screen.findByText('ana@example.com')).toBeInTheDocument();
    expect(screen.getAllByText('Sin identificar').length).toBeGreaterThan(1);
  });
});
