import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import VehicleCatalogDatasheet from '../../../components/edit-vehicle/VehicleCatalogDatasheet';
import api from '../../../lib/axios';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key) => key,
  }),
}));

jest.mock('../../../lib/axios', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
  },
}));

const CATALOG_ITEM = {
  id: 'cat-1',
  spec_scale: '1:32',
  spec_motor: 'S-Can 18,000rpm',
  spec_pinion_gear: '9/27',
  spec_front_wheels: 'Ø15.8',
  spec_rear_wheels: '',
};

describe('VehicleCatalogDatasheet', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    api.get.mockResolvedValue({ data: CATALOG_ITEM });
  });

  test('con ítem de catálogo muestra la ficha entera en solo lectura, motor junto al resto', async () => {
    render(<VehicleCatalogDatasheet catalogItemId="cat-1" />);

    const sheet = await screen.findByTestId('catalog-datasheet-readonly');
    expect(sheet).toHaveTextContent('edit.specs.catalogDatasheetHelp');
    await waitFor(() => {
      expect(sheet).toHaveTextContent('1:32');
    });
    expect(sheet).toHaveTextContent('S-Can 18,000rpm');
    expect(sheet).toHaveTextContent('9/27');
    expect(sheet).toHaveTextContent('Ø15.8');
    expect(sheet).toHaveTextContent('techSpecs.fields.motor');
    expect(sheet).toHaveTextContent('techSpecs.fields.scale');
    expect(sheet.querySelectorAll('input, select, textarea')).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'edit.specs.catalogDatasheetSuggest' })).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/public/catalog/items/cat-1');
  });

  test('combos y checks guardados en el coche se ven si el catálogo no los trae', async () => {
    api.get.mockResolvedValue({
      data: { id: 'cat-1', spec_scale: '1:32', spec_system: null, spec_magnet: null },
    });
    render(
      <VehicleCatalogDatasheet
        catalogItemId="cat-1"
        vehicle={{
          spec_system: 'analog',
          spec_front_rim: 'plastic',
          spec_rear_rim: 'aluminum',
          spec_magnet: true,
          spec_front_lights: true,
          spec_rear_lights: true,
        }}
      />,
    );

    const sheet = await screen.findByTestId('catalog-datasheet-readonly');
    expect(sheet).toHaveTextContent('techSpecs.systemValues.analog');
    expect(sheet).toHaveTextContent('techSpecs.rimValues.plastic');
    expect(sheet).toHaveTextContent('techSpecs.rimValues.aluminum');
    expect(sheet).toHaveTextContent('techSpecs.yes');
    expect(sheet).not.toHaveTextContent('techSpecs.no');
  });

  test('sin enlace al catálogo no muestra el bloque', async () => {
    render(<VehicleCatalogDatasheet catalogItemId={null} />);

    await waitFor(() => {
      expect(api.get).not.toHaveBeenCalled();
    });
    expect(screen.queryByTestId('catalog-datasheet-readonly')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'edit.specs.catalogDatasheetSuggest' })).not.toBeInTheDocument();
  });
});
