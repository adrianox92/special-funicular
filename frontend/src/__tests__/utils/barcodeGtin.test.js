import { parseGtin, isDebouncedCatalogGtin } from '../../utils/barcodeGtin';

describe('barcodeGtin', () => {
  test('acepta EAN-13 con espacios y el GTIN-14 relleno', () => {
    expect(parseGtin('4006 3813 3393 1')).toMatchObject({
      format: 'EAN_13',
      stored: '4006381333931',
      normalized: '04006381333931',
    });
    expect(parseGtin('04006381333931').format).toBe('EAN_13');
    expect(parseGtin('96385074').format).toBe('EAN_8');
    expect(parseGtin('036000291452').format).toBe('UPC_A');
  });

  test('rechaza QR, dígito incorrecto y un GTIN-14 que no es relleno', () => {
    expect(parseGtin('https://tienda.example/p/1')).toBeNull();
    expect(parseGtin('4006381333932')).toBeNull();
    expect(parseGtin('12345678901231')).toBeNull();
  });

  test('el buscador automático no dispara un EAN-8 a medias', () => {
    expect(isDebouncedCatalogGtin('4006381333931')).toBe(true);
    expect(isDebouncedCatalogGtin('96385074')).toBe(false);
    expect(isDebouncedCatalogGtin('SC6378')).toBe(false);
  });
});
