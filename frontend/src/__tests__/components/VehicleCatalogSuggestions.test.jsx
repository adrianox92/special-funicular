import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import VehicleCatalogAssist from '../../components/VehicleCatalogSuggestions';
import api from '../../lib/axios';

jest.mock('../../lib/axios', () => ({
  __esModule: true,
  default: { get: jest.fn() },
}));

jest.mock('../../components/CatalogListingImage', () => ({
  __esModule: true,
  default: ({ alt }) => <img alt={alt || 'catalog'} />,
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key, vars) => {
      const dict = {
        'catalogSuggest.title': '¿Es alguno de estos?',
        'catalogSuggest.hint': 'Sugerencias del catálogo',
        'catalogSuggest.useThis': 'Es este',
        'catalogSuggest.linked': 'Enlazado al catálogo',
        'catalogSuggest.searching': 'Buscando coincidencias…',
        'catalogSuggest.variantsTitle': 'Variantes parecidas — elige la correcta',
        'catalogSuggest.noImage': 'Sin foto',
        'catalogSuggest.seeAll': 'Ver las {{total}} coincidencias',
        'fieldSwap.title': '¿Has intercambiado modelo y referencia?',
        'fieldSwap.body': 'El modelo parece un código ({{model}}) y la referencia un nombre ({{reference}}).',
        'fieldSwap.action': 'Intercambiar',
      };
      let out = dict[key] ?? key;
      if (vars) {
        Object.entries(vars).forEach(([k, v]) => {
          out = out.replace(`{{${k}}}`, String(v));
        });
      }
      return out;
    },
  }),
}));

const aw = {
  id: 'aaaa',
  manufacturer: 'NSR',
  reference: '0135AW',
  model_name: 'Audi R8 LMS AW',
  variant_bits: ['AW'],
  image_url: 'https://cdn.example/aw.jpg',
};
const sw = {
  id: 'bbbb',
  manufacturer: 'NSR',
  reference: '0135SW',
  model_name: 'Audi R8 LMS SW',
  variant_bits: ['SW'],
  image_url: 'https://cdn.example/sw.jpg',
};

function renderAssist(props) {
  return render(
    <MemoryRouter>
      <VehicleCatalogAssist {...props} />
    </MemoryRouter>,
  );
}

describe('VehicleCatalogAssist', () => {
  beforeEach(() => {
    api.get.mockReset();
  });

  test('muestra aviso de intercambio y permite intercambiar', () => {
    const onSwapFields = jest.fn();
    renderAssist({
      manufacturer: 'Scaleauto',
      model: 'U10522S300',
      reference: 'CUPRA LEÓN COMPETICIÓN - J. FILIPPI',
      onSwapFields,
      onSelect: jest.fn(),
    });
    expect(screen.getByText('¿Has intercambiado modelo y referencia?')).toBeInTheDocument();
    expect(screen.getByText(/U10522S300/)).toBeInTheDocument();
    expect(screen.getByText(/CUPRA LEÓN COMPETICIÓN/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Intercambiar' }));
    expect(onSwapFields).toHaveBeenCalledWith(
      expect.objectContaining({
        model: 'CUPRA LEÓN COMPETICIÓN - J. FILIPPI',
        reference: 'U10522S300',
      }),
    );
  });

  test('muestra variantes lado a lado y Es este enlaza', async () => {
    api.get.mockResolvedValue({
      data: {
        groups: [{ key: 'nsr-audi', variant_group: true, items: [aw, sw] }],
      },
    });
    const onSelect = jest.fn();
    renderAssist({
      manufacturer: 'NSR',
      model: 'Audi R8 LMS',
      reference: '',
      onSelect,
    });
    await waitFor(() => {
      expect(screen.getByText('Variantes parecidas — elige la correcta')).toBeInTheDocument();
    });
    expect(screen.getByText('Audi R8 LMS AW')).toBeInTheDocument();
    expect(screen.getByText('Audi R8 LMS SW')).toBeInTheDocument();
    expect(screen.getByText('0135AW')).toBeInTheDocument();
    expect(screen.getByText('0135SW')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Es este' })[0]);
    expect(onSelect).toHaveBeenCalledWith(aw);
  });

  test('si hay más de las que caben, lleva al buscador con lo escrito', async () => {
    api.get.mockResolvedValue({ data: { total: 241, groups: [{ key: 'g', items: [aw, sw] }] } });
    const onSeeAll = jest.fn();
    renderAssist({ manufacturer: 'NSR', model: 'Audi R8', reference: '', onSelect: jest.fn(), onSeeAll });
    fireEvent.click(await screen.findByRole('button', { name: 'Ver las 241 coincidencias' }));
    expect(onSeeAll).toHaveBeenCalledWith('NSR Audi R8');
  });

  test('si ya hay enlace de catálogo no busca', () => {
    renderAssist({
      manufacturer: 'NSR',
      model: 'Audi',
      catalogItemId: 'already',
      onSelect: jest.fn(),
    });
    expect(screen.getByText('Enlazado al catálogo')).toBeInTheDocument();
    expect(api.get).not.toHaveBeenCalled();
  });
});
