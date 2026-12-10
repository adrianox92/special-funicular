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

  test('con ítem de catálogo muestra motor, piñón, ruedas y el botón', async () => {
    render(<VehicleCatalogDatasheet catalogItemId="cat-1" />);

    expect(await screen.findByText('S-Can 18,000rpm')).toBeInTheDocument();
    expect(screen.getByText('9/27')).toBeInTheDocument();
    expect(screen.getByText('Ø15.8')).toBeInTheDocument();
    expect(screen.getByText('techSpecs.fields.rearWheels')).toBeInTheDocument();
    expect(screen.getByText('edit.specs.catalogDatasheetEmpty')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'edit.specs.catalogDatasheetSuggest' })).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/public/catalog/items/cat-1');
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
