import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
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
  useTranslation: () => ({
    t: (key) => key,
  }),
}));

jest.mock('../../components/CatalogBrandSelect', () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock('../../components/CatalogTractionSelect', () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock('../../components/ui/switch', () => ({
  Switch: () => null,
}));

jest.mock('recharts', () => ({
  Bar: () => null,
  BarChart: () => null,
  CartesianGrid: () => null,
  ResponsiveContainer: ({ children }) => <div>{children}</div>,
  Tooltip: () => null,
  XAxis: () => null,
  YAxis: () => null,
}));

const CHANGE_REQUEST = {
  id: 'chg-1',
  catalog_item_id: 'item-1',
  submitter_email: 'pilot@example.com',
  created_at: '2026-12-14T09:03:00.000Z',
  catalog_item_summary: {
    id: 'item-1',
    reference: 'AVS0513',
    manufacturer: 'Avant Slot',
    model_name: 'Peugeot 207 S2000',
  },
  field_diffs: [
    { field: 'spec_motor', label: 'Motor', before: '—', after: 'NC2 red' },
    { field: 'spec_pinion_gear', label: 'Piñón / corona', before: '—', after: '9/27' },
    { field: 'spec_body', label: 'Carrocería', before: 'Plástico', after: 'Plastico' },
    { field: 'spec_system', label: 'Sistema', before: 'Analógico', after: 'Digital' },
  ],
};

function mockAdminGets() {
  api.get.mockImplementation((url) => {
    if (url === '/catalog/stats') {
      return Promise.resolve({
        data: {
          totalItems: 1,
          weightedCompletenessPercent: 80,
          fullyCompletePercent: 0,
          fullyCompleteCount: 0,
          weights: {},
          missing: {},
        },
      });
    }
    if (url === '/catalog/change-requests') {
      return Promise.resolve({ data: { requests: [CHANGE_REQUEST] } });
    }
    if (url === '/catalog/insert-requests') {
      return Promise.resolve({ data: { requests: [] } });
    }
    if (url === '/catalog/brands' || url === '/catalog/items') {
      return Promise.resolve({ data: { brands: [], items: [], totalPages: 1, page: 1 } });
    }
    return Promise.reject(new Error(`unexpected url: ${url}`));
  });
}

describe('AdminSlotCatalog — ediciones propuestas por campo', () => {
  beforeEach(() => {
    jest.clearAllMocks();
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
    mockAdminGets();
    api.post.mockResolvedValue({
      data: { ok: true, status: 'partially_approved', applied_fields: [], rejected_fields: [] },
    });
  });

  async function openQueues() {
    render(
      <MemoryRouter>
        <AdminSlotCatalog />
      </MemoryRouter>,
    );
    const queueTabs = await screen.findAllByRole('tab', { name: /Colas/i });
    await userEvent.click(queueTabs[0]);
    expect(await screen.findByText('Ediciones propuestas')).toBeInTheDocument();
    expect(await screen.findByText('AVS0513')).toBeInTheDocument();
  }

  it('marca todos los campos por defecto y Aprobar envía todos', async () => {
    await openQueues();

    expect(screen.getByLabelText('Aplicar cambio de Motor')).toBeChecked();
    expect(screen.getByLabelText('Aplicar cambio de Carrocería')).toBeChecked();

    await userEvent.click(screen.getByRole('button', { name: 'Aprobar' }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/catalog/change-requests/chg-1/approve', {
        fields: ['spec_motor', 'spec_pinion_gear', 'spec_body', 'spec_system'],
      });
    });
  });

  it('desmarcar un campo envía solo los seleccionados', async () => {
    await openQueues();

    await userEvent.click(screen.getByLabelText('Aplicar cambio de Carrocería'));
    await userEvent.click(screen.getByLabelText('Aplicar cambio de Sistema'));
    expect(screen.getByLabelText('Aplicar cambio de Carrocería')).not.toBeChecked();

    await userEvent.click(screen.getByRole('button', { name: 'Aprobar seleccionados' }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/catalog/change-requests/chg-1/approve', {
        fields: ['spec_motor', 'spec_pinion_gear'],
      });
    });
  });

  it('Rechazar sigue enviando la propuesta completa', async () => {
    window.prompt = jest.fn().mockReturnValue('typo');
    await openQueues();

    await userEvent.click(screen.getByRole('button', { name: 'Rechazar' }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/catalog/change-requests/chg-1/reject', {
        reason: 'typo',
      });
    });
  });

  it('propone el nombre del usuario como autor de la foto y lo envía al marcarlo', async () => {
    const defaultGet = api.get.getMockImplementation();
    api.get.mockImplementation((url) =>
      url === '/catalog/change-requests'
        ? Promise.resolve({
            data: {
              requests: [
                {
                  ...CHANGE_REQUEST,
                  submitter_name: 'Ana Slot',
                  field_diffs: [{ field: 'image_url', label: 'Imagen', kind: 'image', before: null, after: '/a.webp' }],
                },
              ],
            },
          })
        : defaultGet(url),
    );
    await openQueues();

    const credit = screen.getByRole('checkbox', { name: /Imagen proporcionada por/ });
    expect(credit).not.toBeChecked();
    await userEvent.click(credit);
    expect(screen.getByLabelText('Autor de la foto')).toHaveValue('Ana Slot');
    await userEvent.click(screen.getByRole('button', { name: 'Aprobar' }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/catalog/change-requests/chg-1/approve', {
        fields: ['image_url'],
        image_credit_name: 'Ana Slot',
      });
    });
  });
});
