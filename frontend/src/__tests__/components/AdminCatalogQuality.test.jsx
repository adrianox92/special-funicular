import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AdminCatalogQuality from '../../components/AdminCatalogQuality';
import api from '../../lib/axios';

jest.mock('../../lib/axios', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn() } }));
jest.mock('sonner', () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock('../../components/admin/PhotoThumb', () => ({ CatalogPhoto: () => null }));

const item = { id: 'a', reference: 'R1', manufacturer: 'NSR', model_name: 'Porsche 997' };
const status = {
  configured: true, pending: 4000, checked: 0, issues: { photo: 1, duplicate: 0, data: 0 }, run: { running: false },
};

describe('AdminCatalogQuality', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    api.get.mockImplementation((url, { params } = {}) => Promise.resolve({
      data: !url.endsWith('/issues') ? status : {
        issues: params.kind === 'photo' ? [{ id: 'i1', detail: 'Se ve un BMW.', item, other: null }] : [],
        total: params.kind === 'photo' ? 1 : 0,
      },
    }));
    api.post.mockResolvedValue({ data: { ok: true } });
  });

  test('un aviso se puede editar o dar por bueno', async () => {
    const onEdit = jest.fn();
    render(<AdminCatalogQuality onEdit={onEdit} />);
    expect(await screen.findByText('Se ve un BMW.')).toBeInTheDocument();
    userEvent.click(screen.getByRole('button', { name: 'Editar R1' }));
    expect(onEdit).toHaveBeenCalledWith(item, 'i1');
    userEvent.click(screen.getByRole('button', { name: /Está bien/ }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/catalog-quality/issues/i1/dismiss'));
  });

  test('revisar todas las fotos dice el coste y pide confirmación', async () => {
    render(<AdminCatalogQuality onEdit={jest.fn()} />);
    userEvent.click(await screen.findByRole('button', { name: 'Revisar fotos' }));
    expect(await screen.findByText(/Costará unos 2,0 \$/)).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
    userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/catalog-quality/photos/run'));
  });

  test('unificar dos repetidas manda la ficha que se queda y los datos elegidos', async () => {
    const other = { ...item, id: 'b', reference: 'R-1', model_name: 'Porsche 997 GT3' };
    api.get.mockImplementation((url, { params } = {}) => Promise.resolve({
      data: url.endsWith('/merge') ? {
        items: [{ ...item, vehicles: 0 }, { ...other, vehicles: 3 }],
        suggested: 'b',
        fields: [
          { field: 'model_name', label: 'Modelo', values: ['Porsche 997', 'Porsche 997 GT3'] },
          { field: 'spec_color', label: 'Color', values: ['Rojo', null] },
        ],
      } : !url.endsWith('/issues') ? status : {
        issues: params.kind === 'duplicate' ? [{ id: 'i2', detail: 'Repetida.', item, other }] : [],
        total: params.kind === 'duplicate' ? 1 : 0,
      },
    }));
    const onMerged = jest.fn();
    render(<AdminCatalogQuality onEdit={jest.fn()} onMerged={onMerged} />);
    userEvent.click(await screen.findByRole('tab', { name: /Repetidas/ }));
    userEvent.click(await screen.findByRole('button', { name: 'Unificar R1 y R-1' }));
    expect(await screen.findByRole('radio', { name: 'Se queda R-1' })).toBeChecked();
    expect(screen.getByText(/Se completa con la otra ficha: color \(Rojo\)/)).toBeInTheDocument();
    userEvent.click(screen.getByRole('radio', { name: 'Modelo: Porsche 997' }));
    userEvent.click(screen.getByRole('button', { name: 'Unificar' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith(
      '/admin/catalog-quality/issues/i2/merge', { keep: 'b', take: ['model_name'] },
    ));
    await waitFor(() => expect(onMerged).toHaveBeenCalled());
  });
});
