const {
  resolveBaseline,
  deltaBetween,
  buildSummary,
  buildBrandRows,
  buildFieldRows,
} = require('../../lib/catalogSpecCoverage');

const KEYS = [
  'spec_length_mm',
  'spec_height_mm',
  'spec_wheelbase_mm',
  'spec_motor',
  'spec_pinion_gear',
];

function row(date, field, filled, cards, brandId = null, brandName = null) {
  return {
    snapshot_date: date,
    brand_id: brandId,
    brand_name: brandName,
    field_key: field,
    filled_cards: filled,
    total_cards: cards,
    captured_at: `${date}T04:00:00.000Z`,
  };
}

function globalKeyRows(date, filledByField, cards) {
  return [
    ...KEYS.map((field) => row(date, field, filledByField[field] ?? 0, cards)),
    row(date, 'key_any', filledByField.key_any ?? 0, cards),
    row(date, 'key_all', filledByField.key_all ?? 0, cards),
  ];
}

describe('variación de cobertura', () => {
  test('1000/10000 a 1200/10400 da +200, +1,5 pp y +15,4 %', () => {
    const delta = deltaBetween(
      { filled: 1200, cards: 10400 },
      { filled: 1000, cards: 10000 },
    );
    expect(delta.deltaFilled).toBe(200);
    expect(delta.cardsDelta).toBe(400);
    expect(delta.coverage).toBeCloseTo(1200 / 10400, 8);
    expect(delta.deltaPp).toBeCloseTo(1.538461538, 4);
    expect(delta.deltaRelPct).toBeCloseTo(15.38461538, 4);
  });

  test('cobertura inicial 0 deja la variación relativa en null', () => {
    const delta = deltaBetween(
      { filled: 100, cards: 10000 },
      { filled: 0, cards: 10000 },
    );
    expect(delta.deltaRelPct).toBeNull();
    expect(delta.deltaPp).toBeCloseTo(1, 5);
    expect(delta.deltaFilled).toBe(100);
  });

  test('con menos de 7 días el periodo de 7 se marca parcial', () => {
    const window = resolveBaseline(['2026-12-12', '2026-12-13', '2026-12-14'], 7);
    expect(window.status).toBe('partial');
    expect(window.daysAvailable).toBe(2);
    expect(window.baselineDate).toBe('2026-12-12');
    expect(window.asOf).toBe('2026-12-14');

    const summary = buildSummary({
      globalDates: ['2026-12-12', '2026-12-14'],
      period: 7,
      now: new Date('2026-12-14T06:00:00.000Z'),
      capturedAt: '2026-12-14T04:00:00.000Z',
      rows: [
        ...globalKeyRows('2026-12-12', { spec_motor: 10, key_any: 10, key_all: 1 }, 100),
        ...globalKeyRows('2026-12-14', { spec_motor: 12, key_any: 12, key_all: 2 }, 100),
      ],
    });
    expect(summary.baseline.status).toBe('partial');
    expect(summary.baseline.daysAvailable).toBe(2);
    expect(summary.global.keyAny.deltaFilled).toBe(2);
    expect(summary.stale).toBe(false);
  });

  test('un solo snapshot no inventa una variación cero', () => {
    const summary = buildSummary({
      globalDates: ['2026-12-14'],
      period: 7,
      now: new Date('2026-12-14T06:00:00.000Z'),
      capturedAt: '2026-12-14T04:00:00.000Z',
      rows: globalKeyRows('2026-12-14', { key_any: 10, key_all: 1 }, 100),
    });
    expect(summary.baseline.status).toBe('partial');
    expect(summary.baseline.daysAvailable).toBe(0);
    expect(summary.global.keyAny.deltaFilled).toBeNull();
    expect(summary.global.keyAny.deltaRelPct).toBeNull();
  });

  test('un campo que aparece después del baseline queda sin histórico', () => {
    const rows = [
      row('2026-11-14', 'spec_scale', 80, 100),
      row('2026-12-14', 'spec_scale', 90, 100),
      row('2026-12-14', 'spec_motor', 10, 100),
    ];
    const fields = buildFieldRows({
      rows,
      globalDates: ['2026-11-14', '2026-12-14'],
      period: 30,
      now: new Date('2026-12-14T06:00:00.000Z'),
      capturedAt: '2026-12-14T04:00:00.000Z',
    });
    const motor = fields.rows.find((field) => field.key === 'spec_motor');
    const scale = fields.rows.find((field) => field.key === 'spec_scale');
    expect(motor.status).toBe('noHistory');
    expect(motor.deltaFilled).toBeNull();
    expect(scale.status).toBe('ok');
    expect(scale.deltaFilled).toBe(10);
  });

  test('una marca nueva no calcula puntos ni relativa', () => {
    const brandId = '11111111-1111-4111-8111-111111111111';
    const rows = KEYS.map((field) => row('2026-12-14', field, 4, 10, brandId, 'Nueva'));
    rows.push(row('2026-12-14', 'key_any', 6, 10, brandId, 'Nueva'));
    rows.push(row('2026-12-14', 'key_all', 2, 10, brandId, 'Nueva'));
    const brands = buildBrandRows({
      rows,
      trend: [],
      globalDates: ['2026-11-14', '2026-12-14'],
      period: 30,
      minCards: 0,
      now: new Date('2026-12-14T06:00:00.000Z'),
      capturedAt: '2026-12-14T04:00:00.000Z',
    });
    expect(brands.rows).toHaveLength(1);
    expect(brands.rows[0].status).toBe('new');
    expect(brands.rows[0].deltaFilled).toBe(20);
    expect(brands.rows[0].deltaPp).toBeNull();
    expect(brands.rows[0].deltaRelPct).toBeNull();
    expect(brands.rows[0].cardsDelta).toBe(10);
  });

  test('el mínimo de fichas oculta marcas pequeñas', () => {
    const small = '22222222-2222-4222-8222-222222222222';
    const big = '33333333-3333-4333-8333-333333333333';
    const rows = [];
    for (const [brandId, cards, name] of [[small, 5, 'Pequeña'], [big, 40, 'Grande']]) {
      for (const field of KEYS) rows.push(row('2026-12-14', field, 1, cards, brandId, name));
      rows.push(row('2026-12-14', 'key_any', 1, cards, brandId, name));
      rows.push(row('2026-12-14', 'key_all', 0, cards, brandId, name));
    }
    const brands = buildBrandRows({
      rows,
      trend: [],
      globalDates: ['2026-12-14'],
      period: 30,
      minCards: 20,
      now: new Date('2026-12-14T06:00:00.000Z'),
    });
    expect(brands.rows.map((brand) => brand.brandName)).toEqual(['Grande']);
  });
});
