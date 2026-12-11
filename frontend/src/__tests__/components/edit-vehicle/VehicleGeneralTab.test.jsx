import React from 'react';
import { render, screen } from '@testing-library/react';
import VehicleGeneralTab from '../../../components/edit-vehicle/VehicleGeneralTab';
import { useEditVehicle } from '../../../components/edit-vehicle/EditVehicleContext';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key) => key,
  }),
}));

jest.mock('../../../components/edit-vehicle/EditVehicleContext', () => ({
  useEditVehicle: jest.fn(),
}));

jest.mock('../../../components/VehicleCatalogSuggestions', () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock('../../../utils/cachedStorageImageUrl', () => ({
  cachedStorageImageUrl: (url) => url,
}));

beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

const CATALOG_VEHICLE = {
  catalog_item_id: 'cat-1',
  model: 'Audi R8',
  reference: 'C123',
  manufacturer: 'Scalextric',
  type: 'GT',
  traction: '4WD',
  motor_position: 'inline',
  dorsal: '7',
  limited_edition: true,
  limited_edition_unit_number: 12,
};

function mockContext(vehicle) {
  useEditVehicle.mockReturnValue({
    vehicle,
    setVehicle: jest.fn(),
    error: null,
    saving: false,
    navigate: jest.fn(),
    handleSubmit: (e) => e.preventDefault(),
    handleChange: jest.fn(),
    imageFields: [],
    catalogFrontUrl: null,
    previews: {},
    images: {},
    draggingOver: null,
    handleDragEnter: jest.fn(),
    handleDragLeave: jest.fn(),
    handleDragOver: jest.fn(),
    handleDrop: jest.fn(),
    imageRefs: { current: {} },
    openGallery: jest.fn(),
    handleDeleteImage: jest.fn(),
    deletingImage: null,
    handleImageChange: jest.fn(),
  });
}

describe('VehicleGeneralTab — bloqueo de catálogo', () => {
  test('coche de catálogo: modelo, tracción, motor y dorsal editables; identidad de ficha bloqueada', () => {
    mockContext(CATALOG_VEHICLE);
    render(<VehicleGeneralTab />);

    expect(screen.getByLabelText('edit.fields.model')).not.toHaveAttribute('readOnly');
    expect(screen.getByLabelText('edit.fields.traction')).not.toHaveAttribute('readOnly');
    expect(screen.getByLabelText('edit.fields.dorsal')).not.toHaveAttribute('readOnly');
    expect(screen.getByRole('combobox', { name: 'edit.fields.motorPosition' })).not.toBeDisabled();

    expect(screen.getByLabelText('edit.fields.reference')).toHaveAttribute('readOnly');
    expect(screen.getByLabelText('edit.fields.manufacturer')).toHaveAttribute('readOnly');
    expect(screen.getByRole('combobox', { name: 'edit.fields.type' })).toBeDisabled();
    expect(screen.getByRole('switch', { name: 'edit.fields.limitedEdition' })).toBeDisabled();
  });

  test('coche sin catálogo: ningún campo de identidad queda en solo lectura', () => {
    mockContext({ ...CATALOG_VEHICLE, catalog_item_id: null });
    render(<VehicleGeneralTab />);

    expect(screen.getByLabelText('edit.fields.model')).not.toHaveAttribute('readOnly');
    expect(screen.getByLabelText('edit.fields.reference')).not.toHaveAttribute('readOnly');
    expect(screen.getByLabelText('edit.fields.manufacturer')).not.toHaveAttribute('readOnly');
    expect(screen.getByRole('combobox', { name: 'edit.fields.type' })).not.toBeDisabled();
    expect(screen.getByRole('switch', { name: 'edit.fields.limitedEdition' })).not.toBeDisabled();
  });
});
