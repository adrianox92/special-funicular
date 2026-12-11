import { applyCatalogItemToVehicleForm } from '../../utils/catalogVehiclePrefill';

const item = {
  id: '11111111-1111-4111-8111-111111111111',
  model_name: 'CUPRA León Competición',
  reference: 'U10522S300',
  manufacturer: 'Scaleauto',
  vehicle_type: 'Turismo',
  traction: '4x4',
  motor_position: 'inline',
  commercial_release_year: 2023,
  dorsal: '25',
  spec_body: 'Plastic',
};

describe('applyCatalogItemToVehicleForm', () => {
  test('rellena solo huecos y fija catalog_item_id', () => {
    const next = applyCatalogItemToVehicleForm(
      {
        model: 'Mi nombre',
        manufacturer: '',
        reference: '',
        type: '',
        traction: 'Trasera',
        spec_body: '',
      },
      item,
    );
    expect(next.catalog_item_id).toBe(item.id);
    expect(next.model).toBe('Mi nombre');
    expect(next.manufacturer).toBe('Scaleauto');
    expect(next.reference).toBe('U10522S300');
    expect(next.type).toBe('Turismo');
    expect(next.traction).toBe('Trasera');
    expect(next.spec_body).toBe('Plastic');
  });

  test('si los campos están intercambiados, los corrige y no pisa el texto del usuario', () => {
    const next = applyCatalogItemToVehicleForm(
      {
        model: 'U10522S300',
        reference: 'CUPRA LEÓN COMPETICIÓN - J. FILIPPI',
        manufacturer: '',
      },
      item,
    );
    expect(next.model).toBe('CUPRA LEÓN COMPETICIÓN - J. FILIPPI');
    expect(next.reference).toBe('U10522S300');
    expect(next.manufacturer).toBe('Scaleauto');
    expect(next.catalog_item_id).toBe(item.id);
  });

  test('al elegir otro modelo, una spec vacía no conserva la del anterior', () => {
    const first = applyCatalogItemToVehicleForm(
      {},
      { ...item, spec_color: 'Rojo / Negro', spec_motor: 'Shark 25K' },
    );
    const second = applyCatalogItemToVehicleForm(first, {
      ...item,
      id: '22222222-2222-4222-8222-222222222222',
      model_name: 'Otro',
      spec_color: null,
      spec_motor: '',
      spec_body: 'Lexan',
    });
    expect(second.spec_color).toBe('');
    expect(second.spec_motor).toBe('');
    expect(second.spec_body).toBe('Lexan');
    expect(second.model).toBe('CUPRA León Competición');
    expect(second.catalog_item_id).toBe('22222222-2222-4222-8222-222222222222');
  });
});
