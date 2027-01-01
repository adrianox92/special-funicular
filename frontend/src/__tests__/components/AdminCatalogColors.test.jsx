import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AdminCatalogColors from '../../components/AdminCatalogColors';
import api from '../../lib/axios';

jest.mock('../../lib/axios', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn() } }));
jest.mock('sonner', () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock('../../components/admin/PhotoThumb', () => ({ CatalogPhoto: () => null }));

const item = { id: 'a', reference: 'R1', manufacturer: 'NSR', model_name: 'Mosler', color: 'Rojo', spec_color: 'Rojo' };
const status = (over = {}) => ({
  configured: true, pending: 1500, filled: 2, unclear: 0, run: { running: false }, ...over,
});

const mockStatus = (value) => api.get.mockImplementation((url) => Promise.resolve({
  data: url.endsWith('/results') ? { items: [item], total: 1 } : value,
}));

describe('AdminCatalogColors', () => {
  beforeEach(() => jest.clearAllMocks());

  test('la prueba enseña los colores y avisa de que no guarda', async () => {
    mockStatus(status());
    api.post.mockResolvedValue({ data: { items: [item, { ...item, id: 'b', color: null }] } });
    render(<AdminCatalogColors />);
    userEvent.click(await screen.findByRole('button', { name: 'Probar con 12 fotos' }));
    expect(await screen.findByText('Rojo')).toBeInTheDocument();
    expect(screen.getByText(/No se ha guardado nada/)).toBeInTheDocument();
    expect(screen.getByText(/se queda vacío/)).toBeInTheDocument();
  });

  test('rellenar pide confirmación', async () => {
    mockStatus(status());
    api.post.mockResolvedValue({ data: { started: true } });
    render(<AdminCatalogColors />);
    userEvent.click(await screen.findByRole('button', { name: 'Rellenar colores' }));
    expect(api.post).not.toHaveBeenCalled();
    userEvent.click(await screen.findByRole('button', { name: 'Rellenar' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/catalog-colors/run'));
  });

  test('quitar un color lo saca de la lista', async () => {
    mockStatus(status());
    api.post.mockResolvedValue({ data: { ok: true } });
    render(<AdminCatalogColors />);
    userEvent.click(await screen.findByRole('button', { name: /Ver rellenados/ }));
    userEvent.click(await screen.findByRole('button', { name: 'Quitar el color de R1' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/catalog-colors/a/undo'));
    await waitFor(() => expect(screen.queryByText('Mosler')).not.toBeInTheDocument());
  });

  test('sin clave no deja analizar', async () => {
    mockStatus(status({ configured: false }));
    render(<AdminCatalogColors />);
    expect(await screen.findByText(/OPENAI_API_KEY/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rellenar colores' })).toBeDisabled();
  });
});
