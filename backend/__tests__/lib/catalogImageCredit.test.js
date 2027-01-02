const { parseCreditName, suggestedCreditName, fetchImageCredit } = require('../../lib/catalogImageCredit');

const clientWith = (result) => {
  const q = { select: () => q, eq: () => q, maybeSingle: () => Promise.resolve(result) };
  return { from: () => q };
};

describe('catalogImageCredit', () => {
  test('limpia el nombre y rechaza correos y nombres largos', () => {
    expect(parseCreditName('  Ana   Slot ')).toEqual({ ok: true, name: 'Ana Slot' });
    expect(parseCreditName('   ')).toEqual({ ok: true, name: null });
    expect(parseCreditName('ana@example.com').ok).toBe(false);
    expect(parseCreditName('a'.repeat(61)).ok).toBe(false);
  });

  test('sugiere el nombre de piloto, luego el de la cuenta y nunca el correo', () => {
    const user = { email: 'ana@example.com', user_metadata: { full_name: 'Ana López' } };
    expect(suggestedCreditName('AnaSlot', user)).toBe('AnaSlot');
    expect(suggestedCreditName(null, user)).toBe('Ana López');
    expect(suggestedCreditName('ana@example.com', { email: 'ana@example.com', user_metadata: {} })).toBeNull();
  });

  test('el autor solo sale si la ficha conserva su foto', async () => {
    const sb = clientWith({ data: { image_url: 'a.webp', credit_name: 'Ana' }, error: null });
    expect(await fetchImageCredit(sb, { id: '1', image_url: 'a.webp' })).toBe('Ana');
    expect(await fetchImageCredit(sb, { id: '1', image_url: 'b.webp' })).toBeNull();
    expect(await fetchImageCredit(sb, { id: '1', image_url: null })).toBeNull();
  });

  test('sin la tabla la ficha sigue funcionando', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const sb = clientWith({ data: null, error: { message: 'no existe' } });
    expect(await fetchImageCredit(sb, { id: '1', image_url: 'a.webp' })).toBeNull();
    warn.mockRestore();
  });
});
