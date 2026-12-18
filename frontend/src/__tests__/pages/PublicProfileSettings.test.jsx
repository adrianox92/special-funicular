import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import PublicProfileSettings, { changedVehicleSettings } from '../../pages/PublicProfileSettings';
import api from '../../lib/axios';
import i18n from '../../i18n';

jest.mock('../../lib/axios', () => ({
  __esModule: true,
  default: { get: jest.fn(), patch: jest.fn(), put: jest.fn() },
  invalidateApiAccessTokenCache: jest.fn(),
}));

const PROFILE = {
  slug: 'adrian',
  enabled: true,
  display_name: 'Adrian',
  bio: null,
  location: null,
  featured_vehicle_id: 'v1',
  sections: {},
  vehicles_default_visible: true,
  vehicles_default_show_timings: true,
  hidden_competition_ids: [],
};

const VEHICLES = {
  vehicles: [
    { id: 'v1', manufacturer: 'Slot.it', model: 'Porsche 911', type: 'GT', visible: true, show_timings: true, timings_count: 3 },
    { id: 'v2', manufacturer: 'Ninco', model: 'Audi R8', type: 'GT', visible: true, show_timings: false, timings_count: 0 },
  ],
};

const COMPETITIONS = {
  competitions: [{ id: 'c1', name: 'Copa Invierno', status: 'published', event_date: '2027-01-10', hidden: false }],
};

async function renderPage() {
  api.get.mockImplementation((url) => {
    if (url === '/pilot-profile') return Promise.resolve({ data: PROFILE });
    if (url === '/pilot-profile/vehicles') return Promise.resolve({ data: VEHICLES });
    if (url === '/pilot-profile/competitions') return Promise.resolve({ data: COMPETITIONS });
    return Promise.reject(new Error(`unexpected GET ${url}`));
  });
  api.put.mockResolvedValue({ data: { updated: 1 } });
  api.patch.mockImplementation((_url, body) => Promise.resolve({ data: { ...PROFILE, ...body } }));
  await i18n.loadNamespaces(['profile', 'common']);
  await i18n.changeLanguage('es');
  render(
    <MemoryRouter>
      <PublicProfileSettings />
    </MemoryRouter>,
  );
  await screen.findByRole('heading', { level: 1 });
}

describe('changedVehicleSettings', () => {
  test('solo devuelve los coches modificados y fuerza tiempos ocultos si el coche está oculto', () => {
    const saved = VEHICLES.vehicles;
    const current = [{ ...saved[0], visible: false }, saved[1]];
    expect(changedVehicleSettings(current, saved)).toEqual([
      { vehicle_id: 'v1', visible: false, show_timings: false },
    ]);
    expect(changedVehicleSettings(saved, saved)).toEqual([]);
  });
});

describe('PublicProfileSettings', () => {
  beforeEach(() => jest.clearAllMocks());

  test('oculta un coche, quita el destacado y guarda', async () => {
    await renderPage();
    fireEvent.mouseDown(screen.getByRole('tab', { name: /garaje/i }));
    fireEvent.click(screen.getByRole('tab', { name: /garaje/i }));

    const row = await screen.findByTestId('pp-vehicle-v1');
    fireEvent.click(within(row).getByRole('switch', { name: /visible: slot\.it porsche 911/i }));

    const save = await screen.findByRole('button', { name: /guardar cambios/i });
    fireEvent.click(save);

    await waitFor(() => expect(api.patch).toHaveBeenCalled());
    expect(api.put).toHaveBeenCalledWith('/pilot-profile/vehicles', {
      vehicles: [{ vehicle_id: 'v1', visible: false, show_timings: false }],
    });
    const body = api.patch.mock.calls[0][1];
    expect(body.featured_vehicle_id).toBeNull();
    expect(body.sections.collection).toBe(true);
  });

  test('desactiva una sección y oculta una competición', async () => {
    await renderPage();
    const sectionsTab = screen.getByRole('tab', { name: /secciones/i });
    fireEvent.mouseDown(sectionsTab);
    fireEvent.click(sectionsTab);
    fireEvent.click(await screen.findByRole('switch', { name: /palmarés verificado/i }));

    const compTab = screen.getByRole('tab', { name: /competiciones/i });
    fireEvent.mouseDown(compTab);
    fireEvent.click(compTab);
    fireEvent.click(await screen.findByRole('switch', { name: /mostrar: copa invierno/i }));

    fireEvent.click(await screen.findByRole('button', { name: /guardar cambios/i }));
    await waitFor(() => expect(api.patch).toHaveBeenCalled());
    expect(api.put).not.toHaveBeenCalled();
    const body = api.patch.mock.calls[0][1];
    expect(body.sections.palmares).toBe(false);
    expect(body.hidden_competition_ids).toEqual(['c1']);
  });
});
