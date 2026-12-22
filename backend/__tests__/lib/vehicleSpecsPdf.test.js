jest.mock('axios');

const axios = require('axios');
const sharp = require('sharp');
const pdfGenerator = require('../../src/utils/pdfGenerator');

const OWN_PHOTO = 'https://abcd.supabase.co/storage/v1/object/public/vehicle-images/own.webp';
const CATALOG_PHOTO = 'https://abcd.supabase.co/storage/v1/object/public/catalog-images/catalog/911.webp';

const VEHICLE = {
  id: 'v1',
  manufacturer: 'Slot.it',
  model: 'Porsche 962C',
  price: 59.9,
  spec_color: 'Azul',
  spec_weight_g: 70,
  catalog_item: {
    limited_edition_total: 1000,
    image_url: CATALOG_PHOTO,
    spec_color: null,
    spec_weight_g: 72.5,
  },
};

function mockSupabase({ vehicle = VEHICLE, images = [], specs = [] } = {}) {
  const results = {
    vehicles: { data: vehicle, error: null },
    vehicle_images: { data: images, error: null },
    technical_specs: { data: specs, error: null },
  };
  return {
    from: (table) => {
      const builder = {
        single: () => Promise.resolve(results[table]),
        then: (ok, ko) => Promise.resolve(results[table]).then(ok, ko),
      };
      for (const method of ['select', 'eq', 'order']) builder[method] = () => builder;
      return builder;
    },
  };
}

function pageCount(pdf) {
  return (pdf.toString('latin1').match(/\/Type \/Page\b(?!s)/g) || []).length;
}

describe('buildVehicleSpecsPdfBuffer', () => {
  let buildVehicleSpecsPdfBuffer;
  let generate;

  beforeEach(() => {
    generate = jest.spyOn(pdfGenerator, 'generateVehicleSpecsPDF').mockResolvedValue(Buffer.from('pdf'));
    jest.isolateModules(() => {
      jest.doMock('../../src/utils/pdfGenerator', () => ({ generateVehicleSpecsPDF: generate }));
      ({ buildVehicleSpecsPdfBuffer } = require('../../lib/vehicleSpecsPdfBuilder'));
    });
  });

  afterEach(() => {
    generate.mockRestore();
    jest.dontMock('../../src/utils/pdfGenerator');
  });

  test('sin foto propia usa la del catálogo enlazado', async () => {
    await buildVehicleSpecsPdfBuffer(mockSupabase(), 'v1');
    expect(generate.mock.calls[0][0].image).toBe(CATALOG_PHOTO);
  });

  test('la foto propia va antes que la del catálogo', async () => {
    const images = [{ image_url: OWN_PHOTO, view_type: 'left' }];
    await buildVehicleSpecsPdfBuffer(mockSupabase({ images }), 'v1');
    expect(generate.mock.calls[0][0].image).toBe(OWN_PHOTO);
  });

  test('sin foto propia ni catálogo, image es null', async () => {
    const vehicle = { ...VEHICLE, catalog_item: null };
    await buildVehicleSpecsPdfBuffer(mockSupabase({ vehicle }), 'v1');
    expect(generate.mock.calls[0][0].image).toBeNull();
  });

  test('los datos técnicos del catálogo mandan y los huecos se rellenan con los del coche', async () => {
    await buildVehicleSpecsPdfBuffer(mockSupabase(), 'v1');
    expect(generate.mock.calls[0][0]).toMatchObject({ spec_weight_g: 72.5, spec_color: 'Azul' });
  });
});

describe('generateVehicleSpecsPDF', () => {
  const component = { component_type: 'motor', element: 'MX15', price: 18.5, mounted_qty: 2 };

  beforeEach(() => jest.clearAllMocks());

  test('incrusta fotos WebP', async () => {
    const webp = await sharp({ create: { width: 40, height: 20, channels: 3, background: 'red' } })
      .webp()
      .toBuffer();
    axios.get.mockResolvedValue({ data: webp });

    const pdf = await pdfGenerator.generateVehicleSpecsPDF({ ...VEHICLE, image: CATALOG_PHOTO }, [], []);

    expect(axios.get).toHaveBeenCalledWith(CATALOG_PHOTO, expect.any(Object));
    expect(pdf.toString('latin1')).toContain('/DCTDecode');
  });

  test('si la foto no se puede descargar, genera la ficha igualmente', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    axios.get.mockRejectedValue(new Error('404'));
    const pdf = await pdfGenerator.generateVehicleSpecsPDF({ ...VEHICLE, image: CATALOG_PHOTO }, [], []);
    errorSpy.mockRestore();

    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pageCount(pdf)).toBe(1);
  });

  test('coche casi vacío y tablas de varias páginas', async () => {
    const minimal = await pdfGenerator.generateVehicleSpecsPDF({ model: 'Audi R8' }, null, null);
    expect(pageCount(minimal)).toBe(1);

    const many = [{ components: Array.from({ length: 40 }, () => component) }];
    const long = await pdfGenerator.generateVehicleSpecsPDF(VEHICLE, [], many);
    expect(pageCount(long)).toBeGreaterThan(1);
  });
});
