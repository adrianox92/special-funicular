import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import CatalogLinkQueue from '../../../components/admin/CatalogLinkQueue';
import api from '../../../lib/axios';

jest.mock('../../../lib/axios', () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn() },
}));

jest.mock('../../../components/ui/switch', () => ({
  Switch: ({ id, checked, onCheckedChange }) => (
    <input id={id} type="checkbox" checked={checked} onChange={(e) => onCheckedChange(e.target.checked)} />
  ),
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key) => key }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

jest.mock('../../../components/VehicleImageCarouselDialog', () => ({
  __esModule: true,
  default: ({ open, slides }) =>
    open ? <div data-testid="visor">{slides.map((s) => <p key={s.name}>{s.label}</p>)}</div> : null,
}));

// Radix Checkbox mide su tamaño dentro de un formulario; jsdom no trae ResizeObserver.
global.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const ITEM = { id: 'item-1', reference: '50615', manufacturer: 'Ninco', model_name: 'Porsche 911 GT3 Repsol', score: 95, reasons: ['brand_same', 'name_same'] };
const OTHER = { id: 'item-2', reference: '50700', manufacturer: 'Ninco', model_name: 'Seat León', score: null, reasons: ['ref_exact'] };

const SURE = {
  key: 'g1', reference: null, missing_reference: true, manufacturer: 'Ninco', model: 'Porsche 911 GT3 Repsol',
  other_models: [], user_count: 2, vehicle_count: 2, vehicle_ids: ['v1', 'v2'],
  vehicles: [{ id: 'v1', model: 'Porsche 911 Repsol', reference: null, owner: 1 }, { id: 'v2', model: 'Porsche 911 azul', reference: null, owner: 2 }], confidence: 'high', candidates: [ITEM],
};
const SURE_2 = { ...SURE, key: 'g2', reference: '50700', missing_reference: false, model: 'Seat León', vehicle_ids: ['v3'], vehicles: [{ id: 'v3', model: 'Seat León' }], vehicle_count: 1, user_count: 1, candidates: [OTHER] };
const NONE = { ...SURE, key: 'g3', reference: 'ZZ9', missing_reference: false, model: 'Tractor', vehicle_ids: ['v4'], vehicles: [{ id: 'v4', model: 'Tractor' }], vehicle_count: 1, user_count: 1, confidence: 'none', candidates: [] };

const listCalls = () => api.get.mock.calls.filter(([url]) => url === '/admin/catalog-link-queue');
const row = (name) => screen.findByRole('listitem', { name });

describe('CatalogLinkQueue', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.history.replaceState(null, '', '/admin/dashboard');
    api.get.mockImplementation((url) =>
      Promise.resolve({
        data: url.endsWith('/search')
          ? { items: [OTHER] }
          : { counts: { all: 3, high: 2, review: 0, none: 1 }, vehicles_pending: 4, total: 3, rows: [SURE, SURE_2, NONE] },
      }),
    );
    api.post.mockResolvedValue({ data: { updated_count: 2, failed_count: 0 } });
  });

  it('enlaza un coche suelto con un clic', async () => {
    const onLinked = jest.fn();
    render(<CatalogLinkQueue onLinked={onLinked} />);
    expect(within(await row(/Sin referencia Ninco · Porsche/)).getByText('2 vehículos de 2 usuarios')).toBeInTheDocument();
    const item = await row(/50700/);

    await userEvent.click(within(item).getByRole('button', { name: 'Enlazar' }));
    await waitFor(() => expect(onLinked).toHaveBeenCalled());
    expect(api.post).toHaveBeenCalledWith('/admin/catalog-link-queue/link', {
      links: [{ vehicle_ids: ['v3'], catalog_item_id: 'item-2' }],
    });
    await waitFor(() => expect(listCalls()).toHaveLength(2));
  });

  it('con varios coches enlaza solo los marcados y sigue con el resto', async () => {
    render(<CatalogLinkQueue />);
    const item = await row(/Sin referencia Ninco · Porsche/);
    expect(within(item).queryByRole('button', { name: 'Enlazar' })).not.toBeInTheDocument();
    await userEvent.click(within(item).getByRole('button', { name: 'Elegir coches' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getAllByRole('checkbox')).toHaveLength(2);

    await userEvent.click(within(dialog).getByRole('button', { name: 'Desmarcar todos' }));
    expect(within(dialog).getByRole('button', { name: 'Enlazar 0 vehículos' })).toBeDisabled();
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /Porsche 911 Repsol/ }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Enlazar 1 vehículo' }));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith('/admin/catalog-link-queue/link', {
        links: [{ vehicle_ids: ['v1'], catalog_item_id: 'item-1' }],
      }),
    );

    await waitFor(() => expect(within(dialog).queryByRole('checkbox')).not.toBeInTheDocument());
    expect(within(dialog).getByText('1 vehículo de 1 usuario')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Enlazar 1 vehículo' })).toBeDisabled();
  });

  it('filtra por confianza y por falta de referencia', async () => {
    render(<CatalogLinkQueue />);
    await row(/ZZ9/);
    await userEvent.click(screen.getByRole('tab', { name: /Por revisar/ }));
    await waitFor(() => expect(listCalls().at(-1)[1].params.confidence).toBe('review'));
    await userEvent.click(screen.getByLabelText('Solo sin referencia'));
    await waitFor(() => expect(listCalls().at(-1)[1].params.missing_reference).toBe('true'));
  });

  it('acepta los enlaces directos con ref y manufacturer', async () => {
    window.history.replaceState(null, '', '/admin/dashboard?ref=50615&manufacturer=Ninco');
    render(<CatalogLinkQueue />);
    await row(/ZZ9/);
    expect(listCalls()[0][1].params.q).toBe('Ninco 50615');
  });

  it('abre en grande las fotos del garaje y la de la ficha', async () => {
    const photos = [
      { url: 'https://img/1.webp', view_type: 'left', vehicle_id: 'v1' },
      { url: 'https://img/2.webp', view_type: null, vehicle_id: 'v2' },
    ];
    const group = { ...SURE, photos, candidates: [{ ...ITEM, image_url: 'https://img/f.webp' }] };
    api.get.mockResolvedValue({ data: { counts: {}, vehicles_pending: 3, total: 2, rows: [group, NONE] } });
    render(<CatalogLinkQueue />);

    const item = await row(/Sin referencia Ninco · Porsche/);
    await userEvent.click(within(item).getByRole('button', { name: /Ver las 2 fotos del garaje/ }));
    const viewer = await screen.findByTestId('visor');
    expect(viewer).toHaveTextContent('edit.images.left · vehículo 1 de 2');
    expect(viewer).toHaveTextContent('Ninco · Porsche 911 GT3 Repsol · vehículo 2 de 2');
    expect(within(item).getByRole('button', { name: 'Ver la foto de la ficha 50615' })).toBeInTheDocument();
    expect(within(await row(/ZZ9/)).queryByRole('button', { name: /foto/ })).not.toBeInTheDocument();
  });

  it('carga la miniatura, la pide si falta y solo al final usa el original', async () => {
    const photos = [{ url: 'https://img/1.webp', view_type: 'left', vehicle_id: 'v1' }];
    api.get.mockResolvedValue({ data: { counts: {}, vehicles_pending: 2, total: 1, rows: [{ ...SURE, photos }] } });
    render(<CatalogLinkQueue />);
    const button = await screen.findByRole('button', { name: /Ver la foto del garaje/ });
    const img = () => within(button).queryByAltText('');
    expect(img()).toHaveAttribute('src', 'https://img/1-thumb.webp');

    fireEvent.error(img());
    await waitFor(() => expect(img()).toHaveAttribute('src', 'https://img/1-thumb.webp?v=1'));
    expect(api.post).toHaveBeenCalledWith('/admin/catalog-link-queue/photo-thumb', {
      vehicle_id: 'v1',
      url: 'https://img/1.webp',
    });

    fireEvent.error(img());
    expect(img()).toHaveAttribute('src', 'https://img/1.webp');
    fireEvent.error(img());
    expect(img()).toBeNull();
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it('sin propuesta permite buscar la ficha a mano', async () => {
    render(<CatalogLinkQueue />);
    await userEvent.click(within(await row(/ZZ9/)).getByRole('button', { name: 'Buscar ficha' }));
    const dialog = await screen.findByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: 'Enlazar 1 vehículo' });
    expect(confirm).toBeDisabled();

    await userEvent.type(within(dialog).getByLabelText('Buscar en el catálogo'), 'leon');
    await userEvent.click(await within(dialog).findByRole('button', { name: /^50700/ }));
    await userEvent.click(confirm);
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith('/admin/catalog-link-queue/link', {
        links: [{ vehicle_ids: ['v4'], catalog_item_id: 'item-2' }],
      }),
    );
  });

  it('en bloque solo enlaza coches sueltos con la misma referencia, tras confirmar', async () => {
    const single = { ...SURE_2, key: 'g5', vehicle_ids: ['v5'], vehicles: [{ id: 'v5' }] };
    const byName = { ...single, key: 'g6', vehicle_ids: ['v6'], vehicles: [{ id: 'v6' }], candidates: [ITEM] };
    api.get.mockResolvedValue({ data: { counts: {}, vehicles_pending: 5, total: 4, rows: [SURE, SURE_2, single, byName] } });
    render(<CatalogLinkQueue />);
    await userEvent.click(await screen.findByRole('button', { name: /Enlazar las 2 con la misma referencia/ }));
    expect(api.post).not.toHaveBeenCalled();
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Enlazar' }));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(api.post.mock.calls[0][1].links).toEqual([
      { vehicle_ids: ['v3'], catalog_item_id: 'item-2' },
      { vehicle_ids: ['v5'], catalog_item_id: 'item-2' },
    ]);
  });

  it('crea la ficha que falta con los datos del garaje y enlaza sus vehículos', async () => {
    const missing = {
      ...SURE, key: 'g4', reference: '50777', missing_reference: false, model: 'Seat Ibiza', other_models: ['Ibiza Cup'],
      dorsal: '7', confidence: 'review', candidates: [OTHER],
      missing_in_catalog: { manufacturer_id: 'brand-1', reasons: ['brand_format', 'several_users'] },
    };
    api.get.mockImplementation((url) =>
      Promise.resolve({
        data: url === '/public/catalog/brands'
          ? { brands: [{ id: 'brand-1', name: 'Ninco' }] }
          : { counts: { all: 1, high: 0, review: 1, none: 0, missing: 1 }, vehicles_pending: 2, total: 1, rows: [missing] },
      }),
    );
    api.post.mockImplementation((url) =>
      Promise.resolve({ data: url === '/catalog/items' ? { id: 'item-new' } : { updated_count: 2, failed_count: 0 } }),
    );
    render(<CatalogLinkQueue />);
    await userEvent.click(await screen.findByRole('tab', { name: /Faltan en el catálogo/ }));
    await waitFor(() => expect(listCalls().at(-1)[1].params.confidence).toBe('missing'));

    const item = await row(/50777/);
    expect(within(item).queryByRole('button', { name: 'Enlazar' })).not.toBeInTheDocument();
    await waitFor(() => expect(within(item).getByRole('button', { name: 'Crear ficha' })).toBeEnabled());
    await userEvent.click(within(item).getByRole('button', { name: 'Crear ficha' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ibiza Cup' }));
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /Porsche 911 azul/ }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Crear y enlazar 1 vehículo' }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith('/admin/catalog-link-queue/link', {
        links: [{ vehicle_ids: ['v1'], catalog_item_id: 'item-new' }],
      }),
    );
    const [url, body] = api.post.mock.calls[0];
    expect(url).toBe('/catalog/items');
    expect(Object.fromEntries(body)).toEqual({
      reference: '50777', manufacturer_id: 'brand-1', model_name: 'Ibiza Cup', dorsal: '7',
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});
