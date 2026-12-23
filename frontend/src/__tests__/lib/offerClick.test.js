import { offerClickProps, setOfferClickToken } from '../../lib/offerClick';

describe('offerClick', () => {
  let written;
  let spy;

  beforeEach(() => {
    written = [];
    spy = jest.spyOn(document, 'cookie', 'set').mockImplementation((value) => written.push(value));
  });

  afterEach(() => {
    setOfferClickToken(null);
    spy.mockRestore();
  });

  test('con sesión deja el token solo para /go y por unos segundos', () => {
    setOfferClickToken('tok.en.x');
    offerClickProps.onClick();
    expect(written).toEqual(['sdb_click=tok.en.x; Path=/api/go; Max-Age=20; SameSite=Lax']);
  });

  test('sin sesión borra la cookie que pudiera quedar', () => {
    setOfferClickToken('tok.en.x');
    setOfferClickToken(undefined);
    offerClickProps.onAuxClick();
    expect(written).toEqual(['sdb_click=; Path=/api/go; Max-Age=0; SameSite=Lax']);
  });
});
