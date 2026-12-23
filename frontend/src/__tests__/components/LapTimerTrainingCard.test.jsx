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
beforeEach(() => {
  api.get.mockResolvedValue({ data: {} });
});

const badge = () => screen.getByRole('link', { name: 'Descargar Slot Lap Timer en el App Store' });

test('el bloque se muestra a cualquier usuario, con el enlace al App Store', async () => {
  render(<MemoryRouter><LapTimerTrainingCard vehicleId="v1" circuits={circuits} /></MemoryRouter>);
  expect(screen.getByText('Entrenamiento con Lap Timer')).toBeInTheDocument();
  expect(badge()).toHaveAttribute('href', LAP_TIMER_APP_STORE_URL);
  expect(screen.getByRole('button', { name: 'Cronometrar con Lap Timer' })).toBeDisabled();
  await waitFor(() => expect(api.get).toHaveBeenCalled());
});

test('con circuito elegido, el botón abre la app con ese coche', async () => {
  render(
    <MemoryRouter>
      <LapTimerTrainingCard vehicleId="v1" circuits={circuits} initialCircuitId="c1" />
    </MemoryRouter>,
  );
  expect(screen.getByRole('link', { name: 'Cronometrar con Lap Timer' }))
    .toHaveAttribute('href', '/app/timing?vehicle_id=v1&circuit_id=c1&lane=1&guided=1');
  expect(await screen.findByText(/Sin referencia previa/)).toBeInTheDocument();
});

test('en el ordenador, la página de apertura manda al móvil y ofrece la descarga', () => {
  render(<MemoryRouter initialEntries={['/app/timing?vehicle_id=v1']}><AppTimingRedirect /></MemoryRouter>);
  expect(screen.getByText(/Abre esta misma página en tu iPhone/)).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Abrir la app' })).not.toBeInTheDocument();
  expect(badge()).toBeInTheDocument();
});
