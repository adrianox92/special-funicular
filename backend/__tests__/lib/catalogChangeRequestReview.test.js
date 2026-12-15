const {
  parseApprovedFieldsFromBody,
  computeReviewOutcome,
} = require('../../lib/catalogChangeRequestReview');

const PATCH = {
  spec_motor: 'NC2 red',
  spec_pinion_gear: '9/27',
  spec_body: 'Plastico',
  spec_system: 'digital',
};

describe('parseApprovedFieldsFromBody', () => {
  test('sin fields aprueba toda la propuesta', () => {
    const parsed = parseApprovedFieldsFromBody({}, PATCH);
    expect(parsed.ok).toBe(true);
    expect(parsed.all).toBe(true);
    expect(parsed.fields.sort()).toEqual(Object.keys(PATCH).sort());
  });

  test('acepta el subconjunto que está en el patch', () => {
    const parsed = parseApprovedFieldsFromBody(
      { fields: ['spec_motor', 'spec_pinion_gear'] },
      PATCH,
    );
    expect(parsed).toEqual({
      ok: true,
      all: false,
      fields: ['spec_motor', 'spec_pinion_gear'],
    });
  });

  test('rechaza nombres que no están en la propuesta', () => {
    const parsed = parseApprovedFieldsFromBody(
      { fields: ['spec_motor', 'admin_notes'] },
      PATCH,
    );
    expect(parsed.ok).toBe(false);
    expect(parsed.error).toMatch(/admin_notes/);
  });

  test('array vacío no se interpreta como aprobar todo', () => {
    const parsed = parseApprovedFieldsFromBody({ fields: [] }, PATCH);
    expect(parsed.ok).toBe(false);
    expect(parsed.error).toMatch(/al menos un campo/i);
  });

  test('fields que no es array', () => {
    const parsed = parseApprovedFieldsFromBody({ fields: 'spec_motor' }, PATCH);
    expect(parsed.ok).toBe(false);
  });
});

describe('computeReviewOutcome', () => {
  const diffs = ['spec_motor', 'spec_pinion_gear', 'spec_body', 'spec_system'];

  test('aprobación completa', () => {
    expect(
      computeReviewOutcome({ proposalDiffFields: diffs, approvedFields: diffs, all: true }),
    ).toEqual({
      status: 'approved',
      applied_fields: diffs,
      rejected_fields: [],
    });
  });

  test('aprobación parcial', () => {
    expect(
      computeReviewOutcome({
        proposalDiffFields: diffs,
        approvedFields: ['spec_motor', 'spec_pinion_gear'],
        all: false,
      }),
    ).toEqual({
      status: 'partially_approved',
      applied_fields: ['spec_motor', 'spec_pinion_gear'],
      rejected_fields: ['spec_body', 'spec_system'],
    });
  });

  test('si se marcan todos los diffs el status es approved', () => {
    expect(
      computeReviewOutcome({
        proposalDiffFields: diffs,
        approvedFields: diffs,
        all: false,
      }).status,
    ).toBe('approved');
  });
});
