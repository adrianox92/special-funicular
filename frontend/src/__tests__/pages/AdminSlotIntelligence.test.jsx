import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AdminSlotIntelligence from '../../pages/AdminSlotIntelligence';
import api from '../../lib/axios';

jest.mock('../../lib/axios', () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn() },
}));

jest.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'admin-1', email: 'admin@example.com' } }),
}));

// El mock común de react-router-dom no cambia la URL: aquí los filtros viven en ella.
let mockSearch = '';
jest.mock('react-router-dom', () => {
  const { useState } = require('react');
  return {
    Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a>,
    Navigate: () => null,
    useSearchParams: () => {
      const [params, setParams] = useState(() => new URLSearchParams(mockSearch));
      return [params, (next) => {
        const updated = new URLSearchParams(next);
        mockSearch = `?${updated}`;
        setParams(updated);
      }];
    },
  };
});

jest.mock('../../lib/licenseAdmin', () => ({ isLicenseAdminUser: () => true }));

global.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });

const BRAND_ID = '11111111-1111-4111-8111-111111111111';

const PORSCHE = {
  catalog_item_id: 'car-1',
  manufacturer_id: BRAND_ID,
  brand_name: 'Scalextric',
  reference: 'C4032',
  model_name: 'Porsche 911 GT3',
  image_url: 'https://example.com/porsche.jpg',
  discontinued: false,
  owners: 12,
  new_owners: 4,
  prev_new_owners: 1,
  paid_n: 8,
  paid_median: 50,
  paid_p25: 40,
  paid_p75: 60,
  shops: 2,
  shop_min: 45,
  seekers: 1,
  seek_max: 46,
  price_gap_pct: -10,
};
const MOSLER = {
  ...PORSCHE,
  catalog_item_id: 'car-2',
  brand_name: 'NSR',
  reference: '0123',
  model_name: 'Mosler MT900',
  owners: 0,
  new_owners: 0,
  paid_n: 0,
  paid_median: null,
  shops: 0,
  shop_min: null,
  seekers: 3,
  seek_max: 80,
  price_gap_pct: null,
};

const OVERVIEW = {
  ready: true,
  kpis: {
    vehicles_new: { current: 30, previous: 20 },
    vehicles: 600,
    users: 40,
    paid_n: 180,
    paid_median: 49.9,
    paid_p25: 30,
    paid_p75: 70,
    cars_with_owner: 250,
    catalog_items: 1000,
    cars_in_shops: 90,
    shop_median: 55,
    watches: 9,
    watches_new: 2,
    watches_no_shop: 5,
    watches_affordable: 1,
  },
  rising: [PORSCHE],
  unmet: [MOSLER],
  rarity: { none: 750, one: 150, few: 80, some: 15, many: 5 },
  price_bands: [{ from: 0, paid: 1, shop: 0 }, { from: 20, paid: 3, shop: 2 }],
  brands: [
    { manufacturer_id: BRAND_ID, brand_name: 'Scalextric', vehicles: 300, vehicles_new: 5, vehicles_prev: 9, owners: 30, seekers: 1, cars_in_shops: 40, cars_with_owner: 90, catalog_items: 400, paid_median: 45, shop_median: 52 },
    { manufacturer_id: 'b2', brand_name: 'NSR', vehicles: 100, vehicles_new: 20, vehicles_prev: 2, owners: 10, seekers: 6, cars_in_shops: 10, cars_with_owner: 30, catalog_items: 200, paid_median: 70, shop_median: null },
  ],
  shops: [{ shop_id: 's1', name: 'Trofeslot', country_code: 'ES', cars: 60, only_here: 20, compared: 40, cheapest: 10, clicks: { current: 15, previous: 4 }, vehicles_bought: 33 }],
  places: [
    { label: 'trofe slot', shop_name: 'Trofeslot', vehicles: 33, vehicles_new: 2, users: 9, paid_median: 48 },
    { label: 'wallapop', shop_name: null, vehicles: 21, vehicles_new: 0, users: 12, paid_median: 25 },
  ],
};

const DETAIL = {
  ready: true,
  car: PORSCHE,
  clicks: 7,
  offers: [{ offer_id: 'o1', shop_name: 'Trofeslot', price: 45, currency: 'EUR', short_code: 'aaaaaaa' }],
  months: [{ date: '2026-12-01', new_owners: 4 }],
};

let overview;
const lastCarsParams = () =>
  api.get.mock.calls.filter(([url]) => url === '/admin/slot-intelligence/cars').at(-1)[1].params;

function renderPage(search = '') {
  mockSearch = search;
  return render(<AdminSlotIntelligence />);
}

describe('AdminSlotIntelligence', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    overview = OVERVIEW;
    api.get.mockImplementation((url) => {
      if (url === '/admin/slot-intelligence/overview') return Promise.resolve({ data: overview });
      if (url === '/admin/slot-intelligence/cars') {
        return Promise.resolve({ data: { ready: true, rows: [PORSCHE, MOSLER], total: 2, page: 1, total_pages: 1 } });
      }
      if (url === '/admin/slot-intelligence/cars/car-1') return Promise.resolve({ data: DETAIL });
      if (url === '/public/catalog/brands') return Promise.resolve({ data: { brands: [] } });
      return Promise.reject(new Error(`unexpected url: ${url}`));
    });
  });

  it('resume el periodo sin pedir el listado de coches', async () => {
    renderPage();
    const added = await screen.findByTestId('kpi-vehicles_new');
    expect(within(added).getByText('30')).toBeInTheDocument();
    expect(within(added).getByText('+50 %')).toBeInTheDocument();
    expect(within(screen.getByTestId('kpi-coverage')).getByText('25,0 %')).toBeInTheDocument();
    expect(screen.getByText('+4')).toBeInTheDocument();
    expect(screen.getByText('3 lo buscan')).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledTimes(1);
  });

  it('avisa si falta la migración', async () => {
    overview = { ready: false };
    renderPage();
    expect(await screen.findByText(/20261224160000_slot_intelligence_market/)).toBeInTheDocument();
  });

  it('«Ver todos» abre los coches buscados y sin tienda', async () => {
    renderPage();
    await screen.findByText('Se buscan y no hay tienda');
    await userEvent.click(screen.getAllByRole('button', { name: 'Ver todos' })[1]);
    await waitFor(() => expect(lastCarsParams()).toMatchObject({ view: 'wanted_no_shop', sort: 'seekers', page: 1 }));
    expect(mockSearch).toBe('?tab=coches&view=wanted_no_shop&sort=seekers');
  });

  it('lista los coches y compara la tienda con lo pagado', async () => {
    renderPage('?tab=coches&view=inventado');
    const row = await screen.findByRole('row', { name: /Porsche 911 GT3/ });
    expect(row).toHaveTextContent('10 % más barato');
    expect(screen.getByRole('row', { name: /Mosler MT900/ })).not.toHaveTextContent('barato');
    expect(lastCarsParams()).toMatchObject({ view: 'all', sort: 'owners' });
  });

  it('busca por texto', async () => {
    renderPage('?tab=coches');
    await screen.findByText('Porsche 911 GT3');
    await userEvent.type(screen.getByLabelText('Buscar modelo o referencia'), 'mosler');
    await waitFor(() => expect(lastCarsParams().search).toBe('mosler'));
  });

  it('abre el detalle con ofertas', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: /Porsche 911 GT3/ }));
    const sheet = await screen.findByRole('dialog');
    expect(await within(sheet).findByRole('link', { name: 'Trofeslot' })).toHaveAttribute('href', expect.stringContaining('/go/aaaaaaa'));
    expect(document.body.innerHTML).not.toContain('porsche.jpg');
    expect(within(sheet).getByRole('link', { name: 'Ver ficha pública' })).toHaveAttribute('href', '/catalogo/car-1');
  });

  it('ordena las marcas y abre los coches de una', async () => {
    renderPage('?tab=marcas');
    const names = () => screen.getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('button')[0].textContent);
    await screen.findByText('Scalextric');
    expect(names()).toEqual(['Scalextric', 'NSR']);
    await userEvent.click(screen.getByRole('button', { name: 'Nuevos' }));
    expect(names()).toEqual(['NSR', 'Scalextric']);
    await userEvent.click(screen.getByRole('button', { name: 'Scalextric' }));
    await waitFor(() => expect(lastCarsParams().brand_id).toBe(BRAND_ID));
  });

  it('distingue los lugares de compra conectados', async () => {
    renderPage('?tab=tiendas');
    expect(await screen.findByRole('row', { name: /wallapop/ })).toHaveTextContent('Sin conectar');
    expect(screen.getByText('Conectada')).toBeInTheDocument();
    expect(screen.getByText('25,0 %')).toBeInTheDocument();
  });
});
