import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AdminCatalogNews from '../../components/AdminCatalogNews';
import api from '../../lib/axios';

jest.mock('../../lib/axios', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn() } }));
jest.mock('sonner', () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock('../../components/admin/PhotoThumb', () => ({ CatalogPhoto: () => null }));
jest.mock('../../components/CatalogBrandSelect', () => () => null);

const item = (id, over) => ({
  id, reference: `R${id}`, shop_name: `Coche ${id}`, model_name: `Coche ${id}`, manufacturer_id: 'm', manufacturer: 'NSR',
  shops: [{ shop: 'Evotec', url: 'https://e.es/1', name: 'x', price: 60, currency: 'EUR', in_stock: true }], similar: null, ...over,
});
const similar = { id: 's', reference: 'AV1', manufacturer: 'Avant Slot', model_name: 'Manta' };

describe('AdminCatalogNews', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    api.get.mockResolvedValue({
      data: { items: [item('1'), item('2', { manufacturer_id: null, manufacturer: null }), item('3', { similar })], total: 3 },
    });
    api.post.mockResolvedValue({ data: { ok: true, created: 1, existing: 0, incomplete: 0 } });
  });

  test('selecciona solo las completas y pide confirmación para crearlas', async () => {
    render(<AdminCatalogNews onCreate={jest.fn()} />);
    userEvent.click(await screen.findByRole('button', { name: 'Seleccionar las completas (1)' }));
    userEvent.click(screen.getByRole('button', { name: 'Crear 1 ficha' }));
    expect(api.post).not.toHaveBeenCalled();
    userEvent.click(await screen.findByRole('button', { name: 'Crear' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/catalog-news/create', { ids: ['1'] }));
  });

  test('revisar abre el formulario con los datos; descartar y unir llaman a su ruta', async () => {
    const onCreate = jest.fn();
    render(<AdminCatalogNews onCreate={onCreate} />);
    userEvent.click((await screen.findAllByRole('button', { name: 'Revisar y crear' }))[1]);
    expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({ id: '2' }));
    userEvent.click(screen.getAllByRole('button', { name: 'Descartar' })[0]);
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/catalog-news/dismiss', { ids: ['1'] }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Es la misma' })).toBeEnabled());
    userEvent.click(screen.getByRole('button', { name: 'Es la misma' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/catalog-news/3/link', null));
  });
});
