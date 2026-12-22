import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import SmartRaceSessions from '../../pages/SmartRaceSessions';
import api from '../../lib/axios';
import i18n from '../../i18n';

jest.mock('../../lib/axios', () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn(), patch: jest.fn(), put: jest.fn(), delete: jest.fn() },
  invalidateApiAccessTokenCache: jest.fn(),
}));

const VEHICLE = { id: 'v-1', manufacturer: 'Porsche', model: '911 GT3 RSR', reference: 'C1' };
const SESSION = {
  id: 's-1',
  track_name: 'Pista de casa',
  type: 'race',
  status: 'pending',
  started_at: '2026-12-20T18:00:00Z',
  cars: [
    { id: 'c-1', session_id: 's-1', external_name: 'Porsche 911 RSR', driver_name: 'Adri', laps: 12, best_lap_ms: 8012, status: 'pending', suggestions: ['v-1'], lap_times: [{ lap: 1, ms: 8300 }, { lap: 2, ms: 8012 }] },
    { id: 'c-2', session_id: 's-1', external_name: 'Ferrari 488', driver_name: 'Invitado', laps: 11, best_lap_ms: 8400, status: 'imported', vehicle_id: 'v-1' },
  ],
};

describe('SmartRaceSessions', () => {
  beforeEach(async () => {
    await i18n.loadNamespaces(['profile']);
    await i18n.changeLanguage('es');
    api.get.mockImplementation((url) => {
      if (url === '/integrations/smartrace/sessions') return Promise.resolve({ data: { sessions: [SESSION], vehicles: [VEHICLE] } });
      if (url === '/integrations/smartrace') return Promise.resolve({ data: { connected: true, pending_sessions: 1, open_session: null } });
      return Promise.reject(new Error(`unexpected GET ${url}`));
    });
    api.post.mockResolvedValue({ data: { ok: true } });
  });

  test('muestra los coches y empareja con un toque', async () => {
    render(
      <MemoryRouter>
        <SmartRaceSessions />
      </MemoryRouter>,
    );
    expect(await screen.findByText('Pista de casa', {}, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.getByText('Porsche 911 RSR')).toBeInTheDocument();
    expect(screen.getByText(/Guardado en Porsche 911 GT3 RSR/)).toBeInTheDocument();

    // La mejor sugerencia viene preseleccionada: basta con pulsar «Guardar».
    expect(screen.getByRole('combobox', { name: 'Elige un coche de tu garaje' })).toHaveTextContent('Porsche 911 GT3 RSR');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith('/integrations/smartrace/cars/c-1/link', { vehicle_id: 'v-1' }),
    );
  });

  test('«No es mío» descarta el coche', async () => {
    render(
      <MemoryRouter>
        <SmartRaceSessions />
      </MemoryRouter>,
    );
    fireEvent.click(await screen.findByRole('button', { name: /No es mío/ }, { timeout: 4000 }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/integrations/smartrace/cars/c-1/ignore'));
  });

  test('muestra las vueltas al desplegarlas', async () => {
    render(
      <MemoryRouter>
        <SmartRaceSessions />
      </MemoryRouter>,
    );
    fireEvent.click(await screen.findByRole('button', { name: /Ver vueltas/ }, { timeout: 4000 }));
    expect(screen.getByText('8.300 s')).toBeInTheDocument();
    expect(screen.getAllByText('8.012 s').length).toBeGreaterThan(1);
  });
});
