import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import AdminPlatformDashboard from '../../pages/AdminPlatformDashboard';
import api from '../../lib/axios';

jest.mock('../../lib/axios', () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn() },
}));

jest.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'admin-1', email: 'admin@example.com' } }),
}));

jest.mock('../../lib/licenseAdmin', () => ({ isLicenseAdminUser: () => true }));

jest.mock('../../components/admin/CatalogLinkQueue', () => ({
  __esModule: true,
  default: () => <div data-testid="link-queue" />,
}));

jest.mock('../../components/ui/switch', () => ({
  Switch: ({ id, checked, onCheckedChange }) => (
    <input id={id} type="checkbox" checked={checked} onChange={(e) => onCheckedChange(e.target.checked)} />
  ),
}));

const OVERVIEW = {
  ready: true,
  bucket: 'day',
  kpis: { users_active: { current: 30, previous: 20 }, users_new: { current: 2, previous: 5 } },
  totals: { users: 91, vehicles: 1200, sessions: 340, competitions: 12 },
  series: [{ date: '2026-12-21', users_active: 3, users_new: 1, vehicles_new: 4, sessions: 2 }],
  session_sources: [{ source: 'lap_timer', count: 3, users: 2 }],
  vehicle_sources: [{ source: 'unknown', count: 4, users: 1 }],
  funnel: { registered: 91, with_vehicle: 40, with_session: 10, with_session_30d: 3 },
  retention_trend: [{ date: '2026-12-21', registered: 91, with_session_30d: 3 }],
  goal: { target_min_pct: 8, target_max_pct: 10 },
  cohorts: [{ month: '2026-12', registered: 10, with_vehicle: 5, with_session: 2, with_session_30d: 1 }],
  top_users: [{ user_id: 'u1', email: 'piloto@example.com', vehicles: 7, sessions: 9, last_at: '2026-12-21T10:00:00Z' }],
  pending: { catalog_changes: 1, catalog_inserts: 2, barcode_misses: 3, vehicles_unlinked: 72 },
  save_errors_total: 6,
  save_errors: [{ route: 'POST /api/vehicles', status: 400, message: 'Falta la marca', count: 6, users: 2, last_at: '2026-12-21T10:00:00Z' }],
};

const METRICS = {
  vehicles_total: 200,
  vehicles_with_catalog_item_id: 128,
  catalog_brands_period: [{ brand_name: 'Scalextric', vehicle_count: 15, user_count: 8 }],
  catalog_brands_all: [{ brand_name: 'Scalextric', vehicle_count: 128, user_count: 42 }],
  catalog_refs_period: [],
  catalog_refs_all: [{ reference: 'C4032', model_name: 'Porsche 911 GT3', brand_name: 'Scalextric', user_count: 37 }],
};

global.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

let overview;
const calledUrls = () => api.get.mock.calls.map(([url]) => url);

function renderPage(path = '/admin/dashboard') {
  window.history.replaceState(null, '', path);
  return render(
    <MemoryRouter>
      <AdminPlatformDashboard />
    </MemoryRouter>,
  );
}

describe('AdminPlatformDashboard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    overview = OVERVIEW;
    api.get.mockImplementation((url) => {
      if (url === '/admin/platform-overview') return Promise.resolve({ data: overview });
      if (url === '/admin/platform-metrics') return Promise.resolve({ data: METRICS });
      if (url === '/admin/mcp-catalog-usage') return Promise.resolve({ data: { ready: true, lookups_24h: 0, users: [] } });
      return Promise.reject(new Error(`unexpected url: ${url}`));
    });
  });

  it('resume el periodo, lo compara con el anterior y solo pide el resumen', async () => {
    renderPage();
    const active = await screen.findByTestId('kpi-users_active');
    expect(within(active).getByText('30')).toBeInTheDocument();
    expect(within(active).getByText('+50 %')).toBeInTheDocument();
    expect(within(screen.getByTestId('kpi-users_new')).getByText('−3')).toBeInTheDocument();
    expect(screen.getByText('Slot Lap Timer')).toBeInTheDocument();
    expect(calledUrls()).toEqual(['/admin/platform-overview']);
  });

  it('muestra el embudo y la retención frente al objetivo', async () => {
    renderPage();
    expect(await screen.findByText('Por debajo del objetivo')).toBeInTheDocument();
    expect(screen.getAllByText('3,3 %')).toHaveLength(2);
    expect(screen.getByText(/Objetivo: 8–10 %/)).toBeInTheDocument();
  });

  it('desde lo pendiente abre la pestaña del catálogo y la deja en la URL', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: /Coches sin ficha de catálogo/ }));
    expect(await screen.findByText('128 de 200')).toBeInTheDocument();
    expect(screen.getByTestId('link-queue')).toBeInTheDocument();
    expect(window.location.search).toBe('?tab=catalogo');

    expect(screen.getByText('+15 (8)')).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Total histórico'));
    expect(screen.getByText('128 (42)')).toBeInTheDocument();
    expect(screen.getByText('C4032')).toBeInTheDocument();
  });

  it('los enlaces con ?ref= abren el catálogo', async () => {
    renderPage('/admin/dashboard?ref=50615');
    expect(screen.getByTestId('link-queue')).toBeInTheDocument();
    await screen.findByText('128 de 200');
  });

  it('usuarios y sistema muestran su detalle', async () => {
    renderPage('/admin/dashboard?tab=usuarios');
    expect(await screen.findByText('piloto@example.com')).toBeInTheDocument();
    expect(screen.getByText('diciembre de 2026')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Sistema' }));
    expect(await screen.findByText('Falta la marca')).toBeInTheDocument();
    await waitFor(() => expect(calledUrls()).toContain('/admin/mcp-catalog-usage'));
  });

  it('avisa si falta la migración', async () => {
    overview = { ready: false };
    renderPage();
    expect(await screen.findByText(/20261222180000_admin_platform_overview.sql/)).toBeInTheDocument();
  });
});
