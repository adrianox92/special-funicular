'use strict';

const { parseGtin, gtinCandidates } = require('../../lib/barcodeGtin');

describe('parseGtin', () => {
  test('acepta EAN-13, EAN-8, UPC-A y el GTIN-14 con ceros', () => {
    const ean13 = parseGtin('4006381333931');
    expect(ean13).toMatchObject({
      format: 'EAN_13',
      normalized: '04006381333931',
      stored: '4006381333931',
    });

    const spaced = parseGtin('4006 3813 3393 1');
    expect(spaced.format).toBe('EAN_13');
    expect(spaced.normalized).toBe('04006381333931');

    const hyphen = parseGtin('4006-3813-3393-1');
    expect(hyphen.stored).toBe('4006381333931');

    const ean8 = parseGtin('96385074');
    expect(ean8).toMatchObject({ format: 'EAN_8', normalized: '00000096385074', stored: '96385074' });

    const upc = parseGtin('036000291452');
    expect(upc).toMatchObject({ format: 'UPC_A', normalized: '00036000291452', stored: '036000291452' });

    const padded = parseGtin('04006381333931');
    expect(padded).toMatchObject({ format: 'EAN_13', stored: '4006381333931' });
  });

  test('rechaza dígito de control incorrecto, QR y GTIN-14 que no es relleno', () => {
    expect(parseGtin('4006381333932')).toBeNull();
    expect(parseGtin('https://tienda.example/p/1')).toBeNull();
    expect(parseGtin('ABC123')).toBeNull();
    expect(parseGtin('12345678901231')).toBeNull();
    expect(parseGtin('')).toBeNull();
  });

  test('los candidatos incluyen la forma guardada y la de 14 dígitos', () => {
    const parsed = parseGtin('4006381333931');
    expect(gtinCandidates(parsed)).toEqual(expect.arrayContaining(['4006381333931', '04006381333931']));
  });
});
