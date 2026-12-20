import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import Dashboard from '../../pages/Dashboard';
import api from '../../lib/axios';
import i18n from '../../i18n';
import { useAuth } from '../../context/AuthContext';

jest.mock('../../lib/axios', () => ({
  __esModule: true,
  default: { get: jest.fn() },
  invalidateApiAccessTokenCache: jest.fn(),
}));

jest.mock('../../context/AuthContext', () => ({
  useAuth: jest.fn(),
}));

jest.mock('../../components/charts/VehiclesByTypeChart', () => {
  return function MockVehiclesByTypeChart() {
    return <div data-testid="vehicles-by-type-chart">Vehicles By Type Chart</div>;
  };
});

jest.mock('../../components/charts/BrandDistributionChart', () => {
  return function MockBrandDistributionChart() {
    return <div data-testid="brand-distribution-chart">Brand Distribution Chart</div>;
  };
});

jest.mock('../../components/charts/StoreDistributionChart', () => {
  return function MockStoreDistributionChart() {
    return <div data-testid="store-distribution-chart">Store Distribution Chart</div>;
  };
});

jest.mock('../../components/charts/PerformanceByTypeChart', () => {
  return function MockPerformanceByTypeChart() {
    return <div data-testid="performance-by-type-chart">Performance By Type</div>;
  };
});

jest.mock('../../components/charts/InvestmentTimelineChart', () => {
  return function MockInvestmentTimelineChart() {
    return <div data-testid="investment-timeline-chart">Investment Timeline</div>;
  };
});

jest.mock('../../components/tables/TopCostTable', () => {
  return function MockTopCostTable() {
    return <div data-testid="top-cost-table">Top Cost Table</div>;
  };
});

jest.mock('../../components/tables/TopComponentsTable', () => {
  return function MockTopComponentsTable() {
    return <div data-testid="top-components-table">Top Components Table</div>;
  };
});

jest.mock('../../components/LaneComparisonChart', () => {
  return function MockLaneComparisonChart() {
    return <div data-testid="lane-comparison-chart">Lane Comparison</div>;
  };
});

const mockActionItems = {
  generatedAt: new Date().toISOString(),
  nextCompetition: { id: 7, name: 'Copa Invierno', times_remaining: 4, progress_percentage: 60 },
  openCompetitionTimings: [
    { id: 7, name: 'Copa Invierno', times_remaining: 4, total_required_times: 10, progress_percentage: 60 },
  ],
  usualCircuit: null,
  staleVehiclesAtUsualCircuit: [],
  staleDaysThreshold: 60,
  lowStockCritical: [],
};
const mockMaintenance = { recent: [], vehiclesWithoutRecentMaintenanceTotal: 0, staleDaysThreshold: 90 };

const mockMetricsData = {
  totalVehicles: 10,
  modifiedVehicles: 5,
  stockVehicles: 5,
  digitalVehicles: 0,
  museoVehicles: 0,
  tallerVehicles: 0,
  totalInvestment: 5000,
  purchaseInvestment: 4000,
  modificationInvestment: 1000,
  inventoryStockValue: 125.5,
  averageInvestmentPerVehicle: 1000,
  averagePriceIncrement: 25,
  lastUpdate: '2024-03-07',
  activeCompetitions: 0,
  highestIncrementVehicle: {
    model: 'Test Model',
    manufacturer: 'Test Manufacturer',
    price_increment: 30,
    purchase_date: '2024-03-07',
    price: 1000,
    total_price: 1300,
  },
  bestTimeVehicle: {
    model: 'Test Model',
    manufacturer: 'Test Manufacturer',
    best_lap_time: '01:30.000',
    timing_date: '2024-03-07',
    circuit: 'Test Circuit',
    laps: 5,
    lane: 'A',
  },
  investmentHistory: [],
  performanceByType: {},
  trends: {},
  totalTimings: 8,
  timingsLast30Days: 3,
  timingsLast14Days: 3,
  progress: {
    sessionsThisMonth: 2,
    sessionsLastMonth: 1,
    lastSessionDate: '2026-09-10',
    daysSinceLastSession: 7,
    consecutiveWeeksWithSession: 2,
  },
};

const mockChartsData = {
  vehiclesByType: [],
  modificationStats: { modified: 5, stock: 5 },
  topCostVehicles: [],
  topComponents: [],
  brandDistribution: [],
  storeDistribution: [],
};

function mockDashboardGets(metricsOverride) {
  api.get.mockImplementation((url) => {
    if (url === '/dashboard/metrics') {
      return Promise.resolve({
        data: metricsOverride ? { ...mockMetricsData, ...metricsOverride } : mockMetricsData,
      });
    }
    if (url === '/dashboard/charts') return Promise.resolve({ data: mockChartsData });
    if (url === '/dashboard/action-items') return Promise.resolve({ data: mockActionItems });
    if (url === '/dashboard/maintenance-summary') return Promise.resolve({ data: mockMaintenance });
    if (url === '/dashboard/training-goals-summary') return Promise.resolve({ data: { goals: [] } });
    return Promise.reject(new Error(`Not found: ${url}`));
  });
}

describe('Dashboard Component', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    localStorage.clear();
    await i18n.changeLanguage('es');
    useAuth.mockReturnValue({
      user: { email: 'test@example.com', user_metadata: { full_name: 'Tester' } },
    });
    mockDashboardGets();
  });

  const renderDashboard = () =>
    render(
      <BrowserRouter>
        <Dashboard />
      </BrowserRouter>,
    );

  const zeroTimings = {
    totalTimings: 0,
    timingsLast30Days: 0,
    timingsLast14Days: 0,
    bestTimeVehicle: null,
    progress: {
      sessionsThisMonth: 0,
      sessionsLastMonth: 0,
      lastSessionDate: null,
      daysSinceLastSession: null,
      consecutiveWeeksWithSession: 0,
    },
  };

  test('renderiza el componente y los gráficos de colección', async () => {
    renderDashboard();

    await waitFor(() => {
      expect(screen.getByText(/Bienvenido/)).toBeInTheDocument();
    });

    expect(await screen.findByTestId('vehicles-by-type-chart')).toBeInTheDocument();
    expect(await screen.findByTestId('brand-distribution-chart')).toBeInTheDocument();
  });

  test('muestra un esqueleto accesible mientras carga', () => {
    api.get.mockImplementation(() => new Promise(() => {}));

    renderDashboard();
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.getByTestId('dashboard-skeleton')).toBeInTheDocument();
  });

  test('maneja errores de API correctamente', async () => {
    api.get.mockRejectedValueOnce(new Error('API Error'));

    renderDashboard();

    await waitFor(() => {
      expect(screen.getByText('Error al cargar los datos del dashboard')).toBeInTheDocument();
    });
  });

  test('cuatro tarjetas de cifras con el desglose de inversión', async () => {
    renderDashboard();

    await waitFor(() => {
      expect(screen.getByTestId('dashboard-kpi-strip')).toBeInTheDocument();
    });
    const strip = screen.getByTestId('dashboard-kpi-strip');
    expect(strip).toContainElement(screen.getByTestId('kpi-stat-vehicles'));
    expect(strip).toContainElement(screen.getByTestId('kpi-stat-investment'));
    expect(strip).toContainElement(screen.getByTestId('kpi-extra-avg-increment'));
    expect(strip).toContainElement(screen.getByTestId('kpi-stat-competitions'));

    expect(screen.getByTestId('kpi-stat-vehicles')).toHaveTextContent('10');
    expect(screen.getByTestId('kpi-stat-vehicles')).toHaveTextContent('5 modificados');
    expect(screen.getByTestId('kpi-stat-investment')).toHaveTextContent('5000,00');
    expect(screen.getByTestId('kpi-stat-purchases')).toHaveTextContent(/compras de coches/i);
    expect(screen.getByTestId('kpi-stat-purchases')).toHaveTextContent('4000,00');
    expect(screen.getByTestId('kpi-stat-modifications')).toHaveTextContent('1000,00');
    expect(screen.getByTestId('kpi-stat-inventory')).toHaveTextContent(/valor en inventario/i);
    expect(screen.getByTestId('kpi-stat-inventory')).toHaveTextContent('125,50');
    expect(screen.getByTestId('kpi-extra-avg-increment')).toHaveTextContent('Test Manufacturer Test Model');
  });

  test('la clasificación del garaje enlaza a la lista filtrada', async () => {
    renderDashboard();

    await waitFor(() => {
      expect(screen.getByTestId('kpi-stat-vehicles')).toBeInTheDocument();
    });
    const link = screen.getByRole('link', { name: '5 modificados' });
    expect(link).toHaveAttribute('href', '/vehicles?modified=Sí');
  });

  test('actualiza los datos cuando cambian las respuestas de la API', async () => {
    mockDashboardGets({ totalVehicles: 20, modifiedVehicles: 10 });

    renderDashboard();

    await waitFor(() => {
      expect(screen.getByTestId('kpi-stat-vehicles')).toHaveTextContent('20');
    });
  });

  test('Para hoy lista la competición con tiempos pendientes', async () => {
    renderDashboard();

    await waitFor(() => {
      expect(screen.getByTestId('dashboard-today')).toBeInTheDocument();
    });
    const items = screen.getAllByTestId('dashboard-today-item');
    expect(items).toHaveLength(1);
    expect(items[0]).toHaveAttribute('data-kind', 'competition');
    expect(items[0]).toHaveTextContent('Copa Invierno');
    expect(items[0]).toHaveTextContent('Faltan 4 de 10 tiempos');
    expect(within(items[0]).getByRole('link')).toHaveAttribute('href', '/competitions/7?section=race');
    expect(screen.getByTestId('dashboard-today-count')).toHaveTextContent('1 pendiente');
  });

  test('Para hoy muestra «Todo al día» sin tarjetas vacías', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/dashboard/metrics') return Promise.resolve({ data: mockMetricsData });
      if (url === '/dashboard/charts') return Promise.resolve({ data: mockChartsData });
      if (url === '/dashboard/action-items') return Promise.resolve({ data: { staleDaysThreshold: 60 } });
      if (url === '/dashboard/maintenance-summary') return Promise.resolve({ data: mockMaintenance });
      if (url === '/dashboard/training-goals-summary') return Promise.resolve({ data: { goals: [] } });
      return Promise.reject(new Error(`Not found: ${url}`));
    });

    renderDashboard();

    await waitFor(() => {
      expect(screen.getByTestId('dashboard-today-empty')).toHaveTextContent('Todo al día');
    });
    expect(screen.queryAllByTestId('dashboard-today-item')).toHaveLength(0);
  });

  test('si fallan los avisos, lo dice sin romper el dashboard', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/dashboard/metrics') return Promise.resolve({ data: mockMetricsData });
      if (url === '/dashboard/charts') return Promise.resolve({ data: mockChartsData });
      if (url === '/dashboard/action-items') return Promise.reject(new Error('boom'));
      if (url === '/dashboard/maintenance-summary') return Promise.resolve({ data: mockMaintenance });
      if (url === '/dashboard/training-goals-summary') return Promise.reject(new Error('boom'));
      return Promise.reject(new Error(`Not found: ${url}`));
    });

    renderDashboard();

    await waitFor(() => {
      expect(screen.getByTestId('dashboard-today')).toHaveTextContent('no se pudo cargar');
    });
    expect(screen.getByTestId('dashboard-kpi-strip')).toBeInTheDocument();
  });

  test('no duplica el primer tiempo si el checklist de onboarding sigue visible', async () => {
    mockDashboardGets(zeroTimings);

    renderDashboard();

    await waitFor(() => {
      expect(screen.getByText(/Bienvenido/)).toBeInTheDocument();
    });
    expect(screen.queryByTestId('activation-session-nudge')).not.toBeInTheDocument();
    expect(screen.getByTestId('my-progress-card')).toBeInTheDocument();
    expect(screen.getByTestId('my-progress-cta')).toHaveAttribute('href', '/session');
  });

  test('muestra el nudge de primer tiempo encima de Para hoy si el checklist se descartó', async () => {
    useAuth.mockReturnValue({
      user: {
        email: 'test@example.com',
        user_metadata: { full_name: 'Tester', onboarding_dismissed_at: '2026-01-01T00:00:00.000Z' },
      },
    });
    mockDashboardGets(zeroTimings);

    renderDashboard();

    await waitFor(() => {
      expect(screen.getByTestId('activation-session-nudge')).toBeInTheDocument();
    });
    const now = screen.getByTestId('dashboard-now-section');
    const nudge = screen.getByTestId('activation-session-nudge');
    const today = screen.getByTestId('dashboard-today');
    expect(now).toContainElement(nudge);
    expect(nudge.compareDocumentPosition(today) & Node.DOCUMENT_POSITION_FOLLOWING).toBeGreaterThan(0);
    expect(screen.getByTestId('activation-session-nudge-cta')).toHaveAttribute('href', '/session');
    // Tu actividad no repite el CTA si el nudge ya está visible.
    expect(screen.queryByTestId('my-progress-cta')).not.toBeInTheDocument();
  });

  test('no muestra el nudge si hay tiempos en los últimos 14 días', async () => {
    renderDashboard();

    await waitFor(() => {
      expect(screen.getByText(/Bienvenido/)).toBeInTheDocument();
    });
    expect(screen.queryByTestId('activation-session-nudge')).not.toBeInTheDocument();
  });

  test('muestra el nudge suave si hay tiempos en 30 días pero no en 14', async () => {
    mockDashboardGets({ timingsLast30Days: 2, timingsLast14Days: 0 });

    renderDashboard();

    await waitFor(() => {
      expect(screen.getByTestId('activation-session-nudge')).toHaveAttribute('data-variant', 'quiet');
    });
    expect(screen.getByTestId('activation-session-nudge-cta')).toHaveAttribute('href', '/session');
  });

  test('Tu actividad muestra sesiones, delta, racha, objetivo y mejor vuelta', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/dashboard/metrics') return Promise.resolve({ data: mockMetricsData });
      if (url === '/dashboard/charts') return Promise.resolve({ data: mockChartsData });
      if (url === '/dashboard/action-items') return Promise.resolve({ data: mockActionItems });
      if (url === '/dashboard/maintenance-summary') return Promise.resolve({ data: mockMaintenance });
      if (url === '/dashboard/training-goals-summary') {
        return Promise.resolve({
          data: {
            goals: [
              {
                id: 'g1',
                vehicle: { manufacturer: 'Slot.it', model: 'LC2' },
                circuit_name: 'Club',
                lane: 2,
                goal_type: 'lap_time',
                progress_pct: 72,
                current_display: '5.812',
                target_display: '5.700',
              },
            ],
          },
        });
      }
      return Promise.reject(new Error(`Not found: ${url}`));
    });

    renderDashboard();

    await waitFor(() => {
      expect(screen.getByTestId('dashboard-training-goals')).toBeInTheDocument();
    });
    expect(screen.getByTestId('my-progress-sessions')).toHaveTextContent('2');
    expect(screen.getByTestId('my-progress-delta')).toHaveTextContent('+1');
    expect(screen.getByTestId('my-progress-streak')).toHaveTextContent('2');
    expect(screen.getByTestId('dashboard-training-goals')).toHaveTextContent('Slot.it LC2 · Club');
    expect(screen.getByTestId('dashboard-best-lap')).toHaveTextContent('Mejor vuelta en Test Circuit');
    expect(screen.getByTestId('dashboard-best-lap')).toHaveTextContent('01:30.000');
    expect(screen.queryByTestId('my-progress-cta')).not.toBeInTheDocument();
  });

  test('cabecera: Nueva sesión, Añadir vehículo y orden de secciones', async () => {
    renderDashboard();

    await waitFor(() => {
      expect(screen.getByTestId('dashboard-primary-cta')).toBeInTheDocument();
    });

    expect(screen.getByTestId('dashboard-primary-cta')).toHaveAttribute('href', '/session');
    expect(screen.getByTestId('dashboard-primary-cta')).toHaveTextContent('Nueva sesión');
    expect(screen.getByTestId('dashboard-secondary-vehicle-cta')).toHaveAttribute('href', '/vehicles/new');
    expect(screen.getByTestId('dashboard-refresh')).toBeInTheDocument();
    expect(screen.getByTestId('dashboard-more-actions')).toBeInTheDocument();
    expect(screen.getByTestId('dashboard-header')).toHaveTextContent('10 vehículos en colección');
    expect(screen.getByTestId('dashboard-header')).toHaveTextContent('última sesión hace 7 días');

    const order = [
      'dashboard-header',
      'dashboard-today',
      'my-progress-card',
      'dashboard-kpi-strip',
      'dashboard-analytics',
    ].map((id) => screen.getByTestId(id));
    for (let i = 0; i < order.length - 1; i += 1) {
      expect(order[i].compareDocumentPosition(order[i + 1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeGreaterThan(0);
    }
  });

  test('garaje vacío prioriza añadir vehículo y oculta cifras y análisis', async () => {
    mockDashboardGets({
      ...zeroTimings,
      totalVehicles: 0,
      modifiedVehicles: 0,
      stockVehicles: 0,
      totalInvestment: 0,
      purchaseInvestment: 0,
      modificationInvestment: 0,
      averageInvestmentPerVehicle: 0,
    });

    renderDashboard();

    await waitFor(() => {
      expect(screen.getByTestId('dashboard-primary-cta')).toBeInTheDocument();
    });

    expect(screen.getByTestId('dashboard-primary-cta')).toHaveAttribute('href', '/vehicles/new');
    expect(screen.getByTestId('dashboard-secondary-session-cta')).toHaveAttribute('href', '/session');
    expect(screen.getByTestId('dashboard-now-section')).toContainElement(screen.getByTestId('my-progress-card'));
    expect(screen.getByTestId('dashboard-now-section')).toContainElement(screen.getByTestId('dashboard-today'));
    expect(screen.queryByTestId('dashboard-kpi-strip')).not.toBeInTheDocument();
    expect(screen.queryByTestId('dashboard-analytics')).not.toBeInTheDocument();
  });
});
