import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import Inventory from '../../pages/Inventory';
import api from '../../lib/axios';
import i18n from '../../i18n';

jest.mock('../../lib/axios', () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() },
  invalidateApiAccessTokenCache: jest.fn(),
}));

jest.mock('sonner', () => ({ toast: { error: jest.fn(), success: jest.fn() } }));

const HUGE_LIMIT = 10000;

function mockApiGets() {
  api.get.mockImplementation((url) => {
    const path = String(url);
    if (path === '/vehicles' || path.startsWith('/vehicles')) {
      return Promise.resolve({
        data: { vehicles: [], pagination: { total: 0, page: 1, limit: 250, totalPages: 0 } },
      });
    }
    if (path === '/inventory/parts') {
      return Promise.resolve({
        data: { parts: [], pagination: { total: 0, page: 1, limit: 25, totalPages: 0 } },
      });
    }
    if (path === '/inventory') {
      return Promise.resolve({
        data: { items: [], pagination: { total: 0, page: 1, limit: 25, totalPages: 0 } },
      });
    }
    return Promise.reject(new Error(`unexpected url: ${url}`));
  });
}

function inventoryCalls() {
  return api.get.mock.calls.filter(([url]) => {
    const path = String(url);
    return path === '/inventory' || path === '/inventory/parts';
  });
}

function partsCalls() {
  return api.get.mock.calls.filter(([url]) => String(url) === '/inventory/parts');
}

function itemsCalls() {
  return api.get.mock.calls.filter(([url]) => String(url) === '/inventory');
}

describe('Inventory — filtros en query y paginación de servidor', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    window.localStorage.clear();
    mockApiGets();
    await i18n.loadNamespaces(['inventory']);
    await i18n.changeLanguage('es');
  });

  test('pide una página normal, nunca limit=10000, y envía filtros en la query', async () => {
    render(
      <MemoryRouter initialEntries={['/inventory']}>
        <Inventory />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(partsCalls().length).toBeGreaterThan(0);
    });

    const [, initialCfg] = partsCalls()[0];
    expect(initialCfg.params.limit).toBe(25);
    expect(initialCfg.params.page).toBe(1);
    expect(initialCfg.params.limit).not.toBe(HUGE_LIMIT);
    expect(initialCfg.params.q).toBeUndefined();

    const search = screen.getByLabelText(/Buscar/);
    await userEvent.type(search, 'GT');

    await waitFor(
      () => {
        const withQ = partsCalls().filter(([, cfg]) => cfg?.params?.q === 'GT');
        expect(withQ.length).toBeGreaterThan(0);
        expect(
          withQ.every(
            ([, cfg]) => cfg.params.limit === 25 && cfg.params.limit !== HUGE_LIMIT && cfg.params.page === 1,
          ),
        ).toBe(true);
      },
      { timeout: 2000 },
    );

    expect(inventoryCalls().every(([, cfg]) => cfg?.params?.limit !== HUGE_LIMIT)).toBe(true);
  });

  test('al cambiar a líneas de stock pide GET /inventory con page y limit de página', async () => {
    render(
      <MemoryRouter initialEntries={['/inventory']}>
        <Inventory />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(partsCalls().length).toBeGreaterThan(0);
    });

    await userEvent.click(screen.getByRole('tab', { name: 'Líneas de stock' }));

    await waitFor(() => {
      expect(itemsCalls().length).toBeGreaterThan(0);
      expect(screen.getByText('No hay ítems')).toBeInTheDocument();
    });

    const [, cfg] = itemsCalls()[0];
    expect(cfg.params.page).toBe(1);
    expect(cfg.params.limit).toBe(25);
    expect(cfg.params.limit).not.toBe(HUGE_LIMIT);
  });

  test('alterna a tabla y la exportación pide el listado filtrado sin paginación', async () => {
    const partView = {
      part: {
        id: 'p1',
        name: 'Corona 26',
        reference: 'C26',
        category: 'crown',
        manufacturer: 'Ninco',
      },
      stock_qty: 5,
      mounted_qty: 0,
      low_stock: false,
      inventory_lines: [{ id: 'l1', quantity: 5, purchase_price: 2 }],
      mounted_in: [],
    };
    const stockItem = {
      id: 'i1',
      name: 'Corona suelta',
      reference: 'C26',
      category: 'crown',
      quantity: 5,
      unit: 'uds',
      purchase_price: 2,
      purchase_date: '2026-01-15',
      min_stock: null,
      notes: '',
      mounted_vehicles: [],
    };

    api.get.mockImplementation((url, cfg) => {
      const path = String(url);
      if (path === '/vehicles' || path.startsWith('/vehicles')) {
        return Promise.resolve({
          data: { vehicles: [], pagination: { total: 0, page: 1, limit: 250, totalPages: 0 } },
        });
      }
      if (path === '/inventory/parts') {
        if (cfg?.params?.page == null) return Promise.resolve({ data: [partView] });
        return Promise.resolve({
          data: { parts: [partView], pagination: { total: 1, page: 1, limit: 25, totalPages: 1 } },
        });
      }
      if (path === '/inventory') {
        if (cfg?.params?.page == null) return Promise.resolve({ data: [stockItem] });
        return Promise.resolve({
          data: { items: [stockItem], pagination: { total: 1, page: 1, limit: 25, totalPages: 1 } },
        });
      }
      return Promise.reject(new Error(`unexpected url: ${url}`));
    });

    const createObjectURL = jest.fn(() => 'blob:inventory');
    const previousCreate = URL.createObjectURL;
    URL.createObjectURL = createObjectURL;
    const previousMatchMedia = window.matchMedia;
    window.matchMedia = jest.fn().mockImplementation((query) => ({
      matches: false,
      media: query,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    }));

    render(
      <MemoryRouter initialEntries={['/inventory']}>
        <Inventory />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('Corona 26')).toBeInTheDocument();
    });

    expect(screen.getByRole('group', { name: 'Vista' })).toBeInTheDocument();
    await userEvent.click(screen.getByTitle('Vista tabla'));
    expect(window.localStorage.getItem('inventoryLayoutMode')).toBe('table');
    expect(screen.getByRole('columnheader', { name: 'Nombre' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Importe en stock' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Hoja de cálculo/i }));

    await waitFor(() => {
      const exportCall = partsCalls().find(([, cfg]) => cfg?.params?.page == null && cfg?.params?.limit == null);
      expect(exportCall).toBeTruthy();
    });

    await userEvent.click(screen.getByRole('tab', { name: 'Líneas de stock' }));
    await waitFor(() => {
      expect(screen.getByRole('columnheader', { name: 'Importe' })).toBeInTheDocument();
      expect(screen.getByText('Corona suelta')).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole('button', { name: /Hoja de cálculo/i }));

    await waitFor(() => {
      const exportCall = itemsCalls().find(([, cfg]) => cfg?.params?.page == null && cfg?.params?.limit == null);
      expect(exportCall).toBeTruthy();
    });
    expect(createObjectURL).toHaveBeenCalled();
    URL.createObjectURL = previousCreate;
    window.matchMedia = previousMatchMedia;
  });
});
