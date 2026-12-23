import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import Inventory from '../../pages/Inventory';
import api from '../../lib/axios';
import i18n from '../../i18n';

jest.mock('../../lib/axios', () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() },
  invalidateApiAccessTokenCache: jest.fn(),
}));

jest.mock('sonner', () => ({ toast: { error: jest.fn(), success: jest.fn() } }));

const PINION = {
  id: 'p1', reference: 'SC-1129B', name: 'Piñón 9d Acero', brand: 'Scaleauto', category: 'pinion', teeth: 9, rpm: null, size: null,
};
const RIM = {
  id: 'p2', reference: 'SC-4031', name: 'Llanta Aluminio', brand: 'Scaleauto', category: null, teeth: null, rpm: null, size: '15.8 x 8.5 mm',
};

let suggest;

beforeAll(() => {
  global.ResizeObserver = global.ResizeObserver || class {
    observe() {}

    unobserve() {}

    disconnect() {}
  };
  Element.prototype.scrollIntoView = Element.prototype.scrollIntoView || (() => {});
});

beforeEach(async () => {
  jest.clearAllMocks();
  window.localStorage.clear();
  suggest = () => Promise.resolve({ data: { parts: [PINION, RIM] } });
  const pagination = { total: 0, page: 1, limit: 25, totalPages: 0 };
  api.get.mockImplementation((url) => {
    if (url === '/inventory/catalog-suggest') return suggest();
    return Promise.resolve({ data: { vehicles: [], parts: [], items: [], pagination } });
  });
  api.post.mockResolvedValue({ data: {} });
  await i18n.loadNamespaces(['inventory']);
  await i18n.changeLanguage('es');
});

async function openNewItem() {
  render(
    <MemoryRouter initialEntries={['/inventory']}>
      <Inventory />
    </MemoryRouter>,
  );
  await waitFor(() => expect(api.get).toHaveBeenCalled());
  await userEvent.click(screen.getAllByRole('button', { name: /Añadir ítem|Nuevo ítem|Añadir/ })[0]);
  return screen.findByRole('dialog');
}

function search(dialog, text) {
  fireEvent.change(within(dialog).getByPlaceholderText('Referencia, marca o tipo'), { target: { value: text } });
}

test('elegir una pieza rellena el formulario y se guarda con esos datos', async () => {
  const dialog = await openNewItem();
  search(dialog, 'sc-1129');
  await userEvent.click(await within(dialog).findByText('Piñón 9d Acero'));

  expect(api.get).toHaveBeenCalledWith('/inventory/catalog-suggest', expect.objectContaining({ params: { q: 'sc-1129' } }));
  expect(within(dialog).getByLabelText('Nombre')).toHaveValue('Piñón 9d Acero');
  expect(within(dialog).getByLabelText('Referencia')).toHaveValue('SC-1129B');
  await waitFor(() => expect(within(dialog).getByLabelText('Cantidad en stock')).toHaveFocus());

  await userEvent.click(within(dialog).getByRole('button', { name: /^(Guardar|Añadir|Crear)/ }));
  await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
  expect(api.post.mock.calls[0]).toEqual(['/inventory', expect.objectContaining({
    name: 'Piñón 9d Acero', reference: 'SC-1129B', manufacturer: 'Scaleauto', category: 'pinion', teeth: 9, quantity: 1,
  })]);
});

test('Intro elige la pieza marcada y, sin resultados, no guarda el formulario', async () => {
  const dialog = await openNewItem();
  const input = within(dialog).getByPlaceholderText('Referencia, marca o tipo');
  await userEvent.type(input, '{enter}');
  expect(api.post).not.toHaveBeenCalled();

  search(dialog, 'sc');
  await within(dialog).findByText('Llanta Aluminio');
  await userEvent.type(input, '{arrowdown}{enter}');
  expect(within(dialog).getByLabelText('Nombre')).toHaveValue('Llanta Aluminio');
  expect(api.post).not.toHaveBeenCalled();
});

test('sin categoría conocida avisa, y «Cambiar» vacía lo rellenado', async () => {
  const dialog = await openNewItem();
  search(dialog, 'llanta');
  await userEvent.click(await within(dialog).findByText('Llanta Aluminio'));
  expect(within(dialog).getByText(/Elige la categoría/)).toBeInTheDocument();

  await userEvent.click(within(dialog).getByRole('button', { name: 'Cambiar' }));
  expect(within(dialog).getByLabelText('Nombre')).toHaveValue('');
  expect(within(dialog).getByPlaceholderText('Referencia, marca o tipo')).toBeInTheDocument();
});

test('si no está o la búsqueda falla, invita a rellenar a mano', async () => {
  suggest = () => Promise.resolve({ data: { parts: [] } });
  const dialog = await openNewItem();
  search(dialog, 'zzz');
  expect(await within(dialog).findByText(/No está en la lista/)).toBeInTheDocument();

  suggest = () => Promise.reject(new Error('500'));
  search(dialog, 'zzzz');
  expect(await within(dialog).findByText(/No se ha podido buscar/)).toBeInTheDocument();
});
