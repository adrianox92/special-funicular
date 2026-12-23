import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { render, screen, waitFor } from '@testing-library/react';
import LapTimerTrainingCard from '../../components/LapTimerTrainingCard';
import AppTimingRedirect from '../../pages/AppTimingRedirect';
import { LAP_TIMER_APP_STORE_URL } from '../../utils/appTimingLink';
import api from '../../lib/axios';
import i18n from '../../i18n';

jest.mock('../../lib/axios', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn() } }));
jest.mock('../../hooks/useLapTimerPremium', () => ({
  useLapTimerPremium: () => ({ isPremium: false, loading: false }),
}));

const circuits = [{ id: 'c1', name: 'Pista de casa', num_lanes: 2 }];

beforeAll(() => i18n.changeLanguage('es'));
const userAgent = jest.spyOn(window.navigator, 'userAgent', 'get');
const startLink = () => screen.getByRole('link', { name: 'Cronometrar con Lap Timer' });

beforeEach(() => {
  userAgent.mockReturnValue('Mozilla/5.0 (Windows NT 10.0; Win64; x64)');
  api.get.mockResolvedValue({ data: {} });
});

const badge = () => screen.getByRole('link', { name: 'Descargar Slot Lap Timer en el App Store' });

test('el bloque se muestra a cualquier usuario, con el enlace al App Store', async () => {
  render(<MemoryRouter><LapTimerTrainingCard vehicleId="v1" circuits={circuits} /></MemoryRouter>);
  expect(screen.getByText('Entrenamiento con Lap Timer')).toBeInTheDocument();
  expect(badge()).toHaveAttribute('href', LAP_TIMER_APP_STORE_URL);
  expect(startLink()).toHaveAttribute('href', '/app/timing?vehicle_id=v1&guided=0');
  await waitFor(() => expect(api.get).toHaveBeenCalled());
});

test('en el iPhone, el botón abre la app directamente con el coche y el circuito', async () => {
  userAgent.mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)');
  render(
    <MemoryRouter>
      <LapTimerTrainingCard vehicleId="v1" circuits={circuits} initialCircuitId="c1" />
    </MemoryRouter>,
  );
  expect(startLink()).toHaveAttribute(
    'href', 'slotdatabase://timing?vehicle_id=v1&circuit_id=c1&lane=1&guided=1',
  );
  expect(await screen.findByText(/Sin referencia previa/)).toBeInTheDocument();
});

test('en el ordenador, la página de apertura manda al móvil y ofrece la descarga', () => {
  render(<MemoryRouter initialEntries={['/app/timing?vehicle_id=v1']}><AppTimingRedirect /></MemoryRouter>);
  expect(screen.getByText(/Abre esta misma página en tu iPhone/)).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Abrir la app' })).not.toBeInTheDocument();
  expect(badge()).toBeInTheDocument();
});
