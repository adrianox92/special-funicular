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
});
