import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import CatalogSearchResults from '../../components/CatalogSearchResults';
import { useCatalogSearch } from '../../hooks/useCatalogSearch';
import api from '../../lib/axios';

jest.mock('../../lib/axios', () => ({ __esModule: true, default: { get: jest.fn() } }));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key, vars) => (vars ? `${key} ${Object.values(vars).join('/')}` : key) }),
}));

const all = Array.from({ length: 41 }, (_, i) => ({
  id: `id-${i}`, reference: `REF${i}`, manufacturer: 'Fly', model_name: `Renault 5 n${i}`,
}));
const respond = ({ page, limit }) => ({
  data: { items: all.slice((page - 1) * limit, page * limit), total: all.length, partial: false },
});

let search;
function Harness({ onSelect = () => {} }) {
  const results = useCatalogSearch();
  search = results.search;
  return <CatalogSearchResults results={results} onSelect={onSelect} />;
}

beforeEach(() => api.get.mockReset());

test('muestra el total y carga el resto sin repetir fichas', async () => {
  api.get.mockImplementation((_, { params }) => Promise.resolve(respond(params)));
  const onSelect = jest.fn();
  render(<Harness onSelect={onSelect} />);
  await act(() => search('renault 5'));
  expect(screen.getByText('addPage.catalogResultCount 41')).toBeInTheDocument();
  expect(screen.getAllByRole('listitem')).toHaveLength(31);

  fireEvent.click(screen.getByRole('button', { name: 'addPage.catalogLoadMore 11/30/41' }));
  await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(41));
  fireEvent.click(screen.getByRole('button', { name: /REF40/ }));
  expect(onSelect).toHaveBeenCalledWith(all[40]);
});

test('una respuesta atrasada no pisa la búsqueda nueva', async () => {
  let releaseOld;
  api.get.mockImplementation((_, { params }) =>
    params.q === 'ren'
      ? new Promise((resolve) => { releaseOld = () => resolve({ data: { items: [all[7]], total: 1 } }); })
      : Promise.resolve({ data: { items: [all[3]], total: 1 } }),
  );
  render(<Harness />);
  await act(async () => {
    const old = search('ren');
    await search('renault');
    releaseOld();
    await old;
  });
  expect(screen.getByText('REF3')).toBeInTheDocument();
  expect(screen.queryByText('REF7')).not.toBeInTheDocument();
});

test('distingue sin resultados, parecidos y error', async () => {
  render(<Harness />);
  api.get.mockResolvedValueOnce({ data: { items: [], total: 0 } });
  await act(() => search('zzz'));
  expect(screen.getByText('addPage.catalogNoResults')).toBeInTheDocument();
  api.get.mockResolvedValueOnce({ data: { items: [all[0]], total: 1, partial: true } });
  await act(() => search('renault 5 zzz'));
  expect(screen.getByText('addPage.catalogPartial')).toBeInTheDocument();
  api.get.mockRejectedValueOnce(new Error('red'));
  await act(() => search('otra'));
  expect(screen.getByText('addPage.catalogSearchError')).toBeInTheDocument();
});
