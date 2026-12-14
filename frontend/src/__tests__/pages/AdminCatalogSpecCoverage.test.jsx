import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import AdminCatalogSpecCoverage from '../../components/AdminCatalogSpecCoverage';
import AdminSlotCatalog from '../../pages/AdminSlotCatalog';
import api from '../../lib/axios';

jest.mock('../../lib/axios', () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() },
  invalidateApiAccessTokenCache: jest.fn(),
}));

jest.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'admin-1', email: 'admin@example.com' } }),
}));

jest.mock('../../lib/licenseAdmin', () => ({
  isLicenseAdminUser: () => true,
}));

jest.mock('../../lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: jest.fn().mockResolvedValue({ data: { session: null } }),
      refreshSession: jest.fn(),
    },
  },
}));

jest.mock('sonner', () => ({ toast: { error: jest.fn(), success: jest.fn() } }));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key, opts) => opts?.defaultValue || key }),
}));

jest.mock('recharts', () => ({
  Bar: () => null,
  BarChart: () => null,
  CartesianGrid: () => null,
  Line: () => null,
  LineChart: ({ children }) => <div>{children}</div>,
  ResponsiveContainer: ({ children }) => <div>{children}</div>,
  Tooltip: () => null,
  XAxis: () => null,
  YAxis: () => null,
}));

function metric(overrides = {}) {
  return {
    filled: 1000,
    cards: 10000,
    coverage: 0.1,
    deltaFilled: null,
    cardsDelta: null,
    deltaPp: null,
    deltaRelPct: null,
    status: 'partial',
    daysAvailable: 2,
    spark: [],
    ...overrides,
  };
}

function mockCoverage(summary, table = { rows: [] }) {
  api.get.mockImplementation((url) => {
    if (String(url).includes('/summary')) return Promise.resolve({ data: summary });
    if (String(url).includes('/brands') || String(url).includes('/fields')) {
      return Promise.resolve({ data: table });
    }
    if (String(url).includes('/catalog/stats')) {
      return Promise.resolve({ data: { totalItems: 0, weightedCompletenessPercent: 0, missing: {} } });
    }
    if (String(url).includes('/catalog/change-requests') || String(url).includes('/catalog/insert-requests')) {
      return Promise.resolve({ data: { requests: [] } });
    }
    return Promise.resolve({ data: {} });
  });
}

describe('AdminCatalogSpecCoverage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('sin snapshots muestra el estado vacío', async () => {
    mockCoverage({
      asOf: null,
      capturedAt: null,
      stale: true,
      period: 30,
      baseline: { date: null, status: 'empty', daysAvailable: 0 },
      global: null,
    });
    render(<AdminCatalogSpecCoverage />);
    expect(await screen.findByText(/Todavía no hay snapshots/)).toBeInTheDocument();
  });

  test('un periodo parcial muestra los días y n/d cuando no hay relativa', async () => {
    mockCoverage({
      asOf: '2026-12-14',
      capturedAt: '2026-12-14T04:00:00.000Z',
      stale: false,
      period: 30,
      baseline: { date: '2026-12-12', status: 'partial', daysAvailable: 2 },
      global: {
        cards: { value: 10000, delta: null, status: 'partial', daysAvailable: 2, spark: [] },
        keyAny: metric(),
        keyAll: metric({ filled: 100 }),
        keyAvg: metric({ coverage: 0.08, filled: 4000 }),
      },
    });
    render(<AdminCatalogSpecCoverage />);
    expect((await screen.findAllByText(/parcial · 2 días/)).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/n\/d/).length).toBeGreaterThan(0);
  });

  test('cambiar el periodo vuelve a pedir el resumen', async () => {
    mockCoverage({
      asOf: null,
      capturedAt: null,
      stale: true,
      period: 30,
      baseline: { date: null, status: 'empty', daysAvailable: 0 },
      global: null,
    });
    render(<AdminCatalogSpecCoverage />);
    await screen.findByText(/Todavía no hay snapshots/);
    await userEvent.click(screen.getByRole('button', { name: '7 días' }));
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith(
        '/admin/catalog-spec-coverage/summary',
        expect.objectContaining({ params: expect.objectContaining({ period: 7 }) }),
      );
    });
  });
});

describe('AdminSlotCatalog pestaña de cobertura', () => {
  beforeAll(() => {
    if (!Element.prototype.hasPointerCapture) Element.prototype.hasPointerCapture = () => false;
    if (!Element.prototype.setPointerCapture) Element.prototype.setPointerCapture = () => {};
    if (!Element.prototype.releasePointerCapture) Element.prototype.releasePointerCapture = () => {};
    if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
    window.matchMedia = jest.fn().mockImplementation((query) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: jest.fn(),
      removeListener: jest.fn(),
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      dispatchEvent: jest.fn(),
    }));
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockCoverage({
      asOf: null,
      capturedAt: null,
      stale: true,
      period: 30,
      baseline: { date: null, status: 'empty', daysAvailable: 0 },
      global: null,
    });
  });

  test('el admin ve la pestaña y el estado vacío al abrirla', async () => {
    render(
      <MemoryRouter>
        <AdminSlotCatalog />
      </MemoryRouter>,
    );
    const tabs = await screen.findAllByRole('tab', { name: /Cobertura técnica/i });
    await userEvent.click(tabs[0]);
    expect(await screen.findByRole('button', { name: 'Capturar ahora' })).toBeInTheDocument();
    expect(await screen.findByText(/Todavía no hay snapshots/)).toBeInTheDocument();
  });
});
