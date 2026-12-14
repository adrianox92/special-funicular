'use strict';

const {
  CATALOG_SPEC_COVERAGE_FIELDS,
  coverageFieldByKey,
  coverageKeyFieldKeys,
  coverageFieldKeys,
} = require('./catalogSpecCoverageFields');

const PERIODS = [7, 30, 90];
const TOLERANCE_DAYS = 2;
const SPARK_DAYS = 90;
const STALE_MS = 36 * 60 * 60 * 1000;
const DEFAULT_MIN_CARDS = 20;
const PAGE_SIZE = 1000;
const MAX_PAGES = 40;
const SERIES_FIELDS = new Set(['key_any', 'key_all', 'key_avg']);

const BRAND_SORTS = {
  brandName: { kind: 'text', get: (row) => row.brandName },
  cards: { kind: 'num', get: (row) => row.cards },
  cardsDelta: { kind: 'num', get: (row) => row.cardsDelta },
  coverage: { kind: 'num', get: (row) => row.coverage },
  deltaFilled: { kind: 'num', get: (row) => row.deltaFilled },
  deltaPp: { kind: 'num', get: (row) => row.deltaPp },
  deltaRelPct: { kind: 'num', get: (row) => row.deltaRelPct },
  keyAny: { kind: 'num', get: (row) => row.keyAny },
  keyAll: { kind: 'num', get: (row) => row.keyAll },
};

const FIELD_SORTS = {
  label: { kind: 'text', get: (row) => row.label },
  group: { kind: 'text', get: (row) => row.group },
  filled: { kind: 'num', get: (row) => row.filled },
  coverage: { kind: 'num', get: (row) => row.coverage },
  deltaFilled: { kind: 'num', get: (row) => row.deltaFilled },
  deltaPp: { kind: 'num', get: (row) => row.deltaPp },
  deltaRelPct: { kind: 'num', get: (row) => row.deltaRelPct },
};

function parsePeriod(raw) {
  const n = Number(raw);
  return PERIODS.includes(n) ? n : null;
}

function parseMinCards(raw) {
  if (raw == null || raw === '') return DEFAULT_MIN_CARDS;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0 || n > 100000) return null;
  return n;
}

function parseDays(raw) {
  if (raw == null || raw === '') return SPARK_DAYS;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > 400) return null;
  return n;
}

function parseDir(raw) {
  return raw === 'asc' ? 'asc' : 'desc';
}

function isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    String(value || '').trim(),
  );
}

function isoDate(value) {
  return String(value).slice(0, 10);
}

function parseIsoUtc(iso) {
  const [y, m, d] = isoDate(iso).split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function addIsoDays(iso, days) {
  return new Date(parseIsoUtc(iso) + days * 86400000).toISOString().slice(0, 10);
}

function daysBetween(from, to) {
  return Math.round((parseIsoUtc(to) - parseIsoUtc(from)) / 86400000);
}

function brandKey(brandId) {
  return brandId || '';
}

function pointKey(date, brandId, field) {
  return `${isoDate(date)}|${brandKey(brandId)}|${field}`;
}

function coverageRatio(point) {
  if (!point || point.filled == null || point.cards == null || point.cards <= 0) return null;
  const factor = point.factor || 1;
  return point.filled / (point.cards * factor);
}

/**
 * t0 es el snapshot más reciente con fecha <= t - P.
 * Si ese día cae a más de 2 días del objetivo, la variación es aproximada.
 * Si el histórico no llega a t - P, se usa el primero y queda en parcial.
 */
function resolveBaseline(dates, period) {
  const sorted = [...new Set(dates.map(isoDate))].sort();
  if (!sorted.length) {
    return { asOf: null, baselineDate: null, status: 'empty', daysAvailable: 0 };
  }
  const asOf = sorted[sorted.length - 1];
  const target = addIsoDays(asOf, -period);
  const atOrBefore = sorted.filter((date) => date <= target);
  if (!atOrBefore.length) {
    const first = sorted[0];
    if (first === asOf) {
      return { asOf, baselineDate: null, status: 'partial', daysAvailable: 0 };
    }
    return {
      asOf,
      baselineDate: first,
      status: 'partial',
      daysAvailable: daysBetween(first, asOf),
    };
  }
  const baselineDate = atOrBefore[atOrBefore.length - 1];
  const gap = daysBetween(baselineDate, target);
  const daysAvailable = daysBetween(baselineDate, asOf);
  if (gap > TOLERANCE_DAYS) {
    return { asOf, baselineDate, status: 'approx', daysAvailable };
  }
  if (daysAvailable < period) {
    return { asOf, baselineDate, status: 'partial', daysAvailable };
  }
  return { asOf, baselineDate, status: 'ok', daysAvailable };
}

function deltaBetween(current, baseline) {
  const coverage = coverageRatio(current);
  if (!current) {
    return {
      filled: null,
      cards: null,
      coverage: null,
      deltaFilled: null,
      cardsDelta: null,
      deltaPp: null,
      deltaRelPct: null,
    };
  }
  if (!baseline) {
    return {
      filled: current.filled,
      cards: current.cards,
      coverage,
      deltaFilled: null,
      cardsDelta: null,
      deltaPp: null,
      deltaRelPct: null,
    };
  }
  const baseCoverage = coverageRatio(baseline);
  return {
    filled: current.filled,
    cards: current.cards,
    coverage,
    deltaFilled: current.filled - baseline.filled,
    cardsDelta: current.cards - baseline.cards,
    deltaPp: coverage != null && baseCoverage != null ? (coverage - baseCoverage) * 100 : null,
    deltaRelPct:
      coverage != null && baseCoverage != null && baseCoverage > 0
        ? ((coverage - baseCoverage) / baseCoverage) * 100
        : null,
  };
}

function deltaForNew(current) {
  return {
    filled: current.filled,
    cards: current.cards,
    coverage: coverageRatio(current),
    deltaFilled: current.filled,
    cardsDelta: current.cards,
    deltaPp: null,
    deltaRelPct: null,
  };
}

function indexSnapshots(rows) {
  const map = new Map();
  for (const row of rows || []) {
    const date = isoDate(row.snapshot_date);
    const brandId = row.brand_id || null;
    map.set(pointKey(date, brandId, row.field_key), {
      date,
      brandId,
      brandName: row.brand_name || null,
      field: row.field_key,
      filled: row.filled_cards,
      cards: row.total_cards,
      capturedAt: row.captured_at || null,
      factor: 1,
    });
  }
  return map;
}

function getPoint(map, date, brandId, field) {
  if (!date) return null;
  return map.get(pointKey(date, brandId, field)) || null;
}

function keyAvgPoint(map, date, brandId, keyFields) {
  if (!date) return null;
  let filled = 0;
  let cards = null;
  let brandName = null;
  for (const field of keyFields) {
    const point = getPoint(map, date, brandId, field);
    if (!point) return null;
    filled += point.filled;
    cards = point.cards;
    brandName = point.brandName || brandName;
  }
  return {
    date,
    brandId: brandId || null,
    brandName,
    filled,
    cards,
    field: 'key_avg',
    factor: keyFields.length,
  };
}

function vary(current, baselinePoint, windowInfo, missingKind) {
  if (!current) {
    return { status: 'empty', daysAvailable: 0, ...deltaBetween(null, null) };
  }
  if (!windowInfo.baselineDate) {
    return { status: 'partial', daysAvailable: 0, ...deltaBetween(current, null) };
  }
  if (!baselinePoint) {
    if (missingKind === 'new') {
      return { status: 'new', daysAvailable: windowInfo.daysAvailable, ...deltaForNew(current) };
    }
    return { status: 'noHistory', daysAvailable: windowInfo.daysAvailable, ...deltaBetween(current, null) };
  }
  return {
    status: windowInfo.status,
    daysAvailable: windowInfo.daysAvailable,
    ...deltaBetween(current, baselinePoint),
  };
}

function datesInMap(map, brandId, field) {
  const prefix = `${brandKey(brandId)}|`;
  const dates = [];
  for (const key of map.keys()) {
    const [date, brand, rowField] = key.split('|');
    if (`${brand}|` === prefix && rowField === field) dates.push(date);
  }
  return dates.sort();
}

function sparkFromPoints(asOf, points) {
  const start = addIsoDays(asOf, -(SPARK_DAYS - 1));
  return points
    .filter((point) => point && point.date >= start && point.date <= asOf && point.value != null)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-SPARK_DAYS);
}

function sparkCoverage(map, asOf, brandId, field, keyFields) {
  const dates = field === 'key_avg'
    ? uniqueDatesForBrand(map, brandId, keyFields)
    : datesInMap(map, brandId, field);
  const points = dates.map((date) => {
    const point = field === 'key_avg'
      ? keyAvgPoint(map, date, brandId, keyFields)
      : getPoint(map, date, brandId, field);
    if (!point) return null;
    return { date, value: coverageRatio(point) };
  });
  return sparkFromPoints(asOf, points);
}

function sparkCount(map, asOf, brandId, field) {
  const points = datesInMap(map, brandId, field).map((date) => {
    const point = getPoint(map, date, brandId, field);
    if (!point) return null;
    return { date, value: point.cards };
  });
  return sparkFromPoints(asOf, points);
}

function uniqueDatesForBrand(map, brandId, keyFields) {
  const dates = new Set();
  for (const field of keyFields) {
    for (const date of datesInMap(map, brandId, field)) dates.add(date);
  }
  return [...dates].sort();
}

function isStale(capturedAt, now) {
  if (!capturedAt) return true;
  const time = new Date(capturedAt).getTime();
  if (Number.isNaN(time)) return true;
  return now.getTime() - time > STALE_MS;
}

function emptySummary(period) {
  return {
    asOf: null,
    capturedAt: null,
    stale: true,
    period,
    baseline: { date: null, status: 'empty', daysAvailable: 0 },
    global: null,
  };
}

function baselinePayload(windowInfo) {
  return {
    date: windowInfo.baselineDate,
    status: windowInfo.status,
    daysAvailable: windowInfo.daysAvailable,
    approx: windowInfo.status === 'approx',
  };
}

function buildSummary({ rows, globalDates, period, now = new Date(), capturedAt = null }) {
  const dates = globalDates && globalDates.length ? globalDates : [];
  const windowInfo = resolveBaseline(dates, period);
  if (!windowInfo.asOf) return emptySummary(period);
  const map = indexSnapshots(rows);
  const keyFields = coverageKeyFieldKeys();
  const latestPoint = getPoint(map, windowInfo.asOf, null, 'key_any');
  const resolvedCapturedAt = capturedAt || latestPoint?.capturedAt || null;

  function fieldMetric(field) {
    const current = getPoint(map, windowInfo.asOf, null, field);
    const baseline = getPoint(map, windowInfo.baselineDate, null, field);
    return {
      ...vary(current, baseline, windowInfo, 'field'),
      spark: sparkCoverage(map, windowInfo.asOf, null, field, keyFields),
    };
  }

  const cardsPoint = latestPoint || getPoint(map, windowInfo.asOf, null, keyFields[0]);
  const cardsBaseline = windowInfo.baselineDate
    ? (getPoint(map, windowInfo.baselineDate, null, 'key_any')
      || getPoint(map, windowInfo.baselineDate, null, keyFields[0]))
    : null;
  const cardsVariation = vary(cardsPoint, cardsBaseline, windowInfo, 'field');
  const keyAvg = vary(
    keyAvgPoint(map, windowInfo.asOf, null, keyFields),
    keyAvgPoint(map, windowInfo.baselineDate, null, keyFields),
    windowInfo,
    'field',
  );

  return {
    asOf: windowInfo.asOf,
    capturedAt: resolvedCapturedAt,
    stale: isStale(resolvedCapturedAt, now),
    period,
    baseline: baselinePayload(windowInfo),
    global: {
      cards: {
        value: cardsPoint ? cardsPoint.cards : null,
        delta: cardsVariation.cardsDelta,
        status: cardsVariation.status,
        daysAvailable: cardsVariation.daysAvailable,
        spark: sparkCount(map, windowInfo.asOf, null, cardsPoint?.field || 'key_any'),
      },
      keyAny: fieldMetric('key_any'),
      keyAll: fieldMetric('key_all'),
      keyAvg: {
        ...keyAvg,
        spark: sparkCoverage(map, windowInfo.asOf, null, 'key_avg', keyFields),
      },
    },
  };
}

function sortRows(rows, sorts, sort, dir) {
  const spec = sorts[sort] || sorts.coverage || sorts.filled;
  const direction = dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const av = spec.get(a);
    const bv = spec.get(b);
    if (spec.kind === 'text') {
      return String(av || '').localeCompare(String(bv || ''), 'es') * direction;
    }
    const aNil = av == null || Number.isNaN(av);
    const bNil = bv == null || Number.isNaN(bv);
    if (aNil && bNil) return 0;
    if (aNil) return 1;
    if (bNil) return -1;
    if (av === bv) return 0;
    return av < bv ? -direction : direction;
  });
}

function buildBrandRows({
  rows,
  trend,
  globalDates,
  period,
  minCards = DEFAULT_MIN_CARDS,
  sort = 'coverage',
  dir = 'desc',
  capturedAt = null,
  now = new Date(),
}) {
  const windowInfo = resolveBaseline(globalDates || [], period);
  if (!windowInfo.asOf) {
    return {
      asOf: null,
      capturedAt: null,
      stale: true,
      period,
      baseline: { date: null, status: 'empty', daysAvailable: 0 },
      minCards,
      sort,
      dir,
      rows: [],
    };
  }
  const map = indexSnapshots(rows);
  const keyFields = coverageKeyFieldKeys();
  const trendRows = asTrendArray(trend);
  const brands = new Map();
  for (const row of rows || []) {
    if (!row.brand_id || isoDate(row.snapshot_date) !== windowInfo.asOf) continue;
    if (!brands.has(row.brand_id)) {
      brands.set(row.brand_id, row.brand_name || null);
    } else if (row.brand_name) {
      brands.set(row.brand_id, row.brand_name);
    }
  }

  const built = [];
  for (const [brandId, brandName] of brands) {
    const current = keyAvgPoint(map, windowInfo.asOf, brandId, keyFields);
    if (!current) continue;
    const baseline = keyAvgPoint(map, windowInfo.baselineDate, brandId, keyFields);
    const variation = vary(current, baseline, windowInfo, 'new');
    const anyPoint = getPoint(map, windowInfo.asOf, brandId, 'key_any');
    const allPoint = getPoint(map, windowInfo.asOf, brandId, 'key_all');
    const cardsBaseline = getPoint(map, windowInfo.baselineDate, brandId, 'key_any');
    if ((current.cards || 0) < minCards) continue;
    built.push({
      brandId,
      brandName: brandName || current.brandName,
      cards: current.cards,
      cardsDelta: cardsBaseline ? current.cards - cardsBaseline.cards : variation.status === 'new' ? current.cards : null,
      coverage: variation.coverage,
      filled: variation.filled,
      deltaFilled: variation.deltaFilled,
      deltaPp: variation.deltaPp,
      deltaRelPct: variation.deltaRelPct,
      keyAny: anyPoint ? anyPoint.filled : null,
      keyAll: allPoint ? allPoint.filled : null,
      status: variation.status,
      daysAvailable: variation.daysAvailable,
      spark: sparkFromTrend(trendRows, brandId, keyFields.length, windowInfo.asOf),
    });
  }

  return {
    asOf: windowInfo.asOf,
    capturedAt,
    stale: isStale(capturedAt, now),
    period,
    baseline: baselinePayload(windowInfo),
    minCards,
    sort: BRAND_SORTS[sort] ? sort : 'coverage',
    dir: dir === 'asc' ? 'asc' : 'desc',
    rows: sortRows(built, BRAND_SORTS, BRAND_SORTS[sort] ? sort : 'coverage', dir),
  };
}

function buildFieldRows({
  rows,
  globalDates,
  period,
  brandId = null,
  sort = 'coverage',
  dir = 'desc',
  capturedAt = null,
  now = new Date(),
}) {
  const windowInfo = resolveBaseline(globalDates || [], period);
  if (!windowInfo.asOf) {
    return {
      asOf: null,
      capturedAt: null,
      stale: true,
      period,
      brandId,
      baseline: { date: null, status: 'empty', daysAvailable: 0 },
      sort,
      dir,
      rows: [],
    };
  }
  const map = indexSnapshots(rows);
  const keyFields = coverageKeyFieldKeys();
  const brandExisted = Boolean(
    brandId
    && windowInfo.baselineDate
    && CATALOG_SPEC_COVERAGE_FIELDS.some((field) => getPoint(map, windowInfo.baselineDate, brandId, field.key)),
  );
  const missingKind = brandId && !brandExisted ? 'new' : 'field';
  const built = CATALOG_SPEC_COVERAGE_FIELDS.map((field) => {
    const current = getPoint(map, windowInfo.asOf, brandId, field.key);
    const baseline = getPoint(map, windowInfo.baselineDate, brandId, field.key);
    const variation = vary(current, baseline, windowInfo, missingKind);
    return {
      key: field.key,
      label: field.label,
      group: field.group,
      isKey: Boolean(field.isKey),
      filled: variation.filled,
      cards: variation.cards,
      coverage: variation.coverage,
      deltaFilled: variation.deltaFilled,
      deltaPp: variation.deltaPp,
      deltaRelPct: variation.deltaRelPct,
      status: current ? variation.status : 'empty',
      daysAvailable: variation.daysAvailable,
      spark: sparkCoverage(map, windowInfo.asOf, brandId, field.key, keyFields),
    };
  });

  return {
    asOf: windowInfo.asOf,
    capturedAt,
    stale: isStale(capturedAt, now),
    period,
    brandId,
    baseline: baselinePayload(windowInfo),
    sort: FIELD_SORTS[sort] ? sort : 'coverage',
    dir: dir === 'asc' ? 'asc' : 'desc',
    rows: sortRows(built, FIELD_SORTS, FIELD_SORTS[sort] ? sort : 'coverage', dir),
  };
}

function asTrendArray(trend) {
  if (Array.isArray(trend)) return trend;
  if (typeof trend === 'string') {
    try {
      const parsed = JSON.parse(trend);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function sparkFromTrend(trendRows, brandId, keyCount, asOf) {
  const start = addIsoDays(asOf, -(SPARK_DAYS - 1));
  return trendRows
    .filter((row) => (row.brand_id || null) === (brandId || null))
    .filter((row) => isoDate(row.snapshot_date) >= start && isoDate(row.snapshot_date) <= asOf)
    .filter((row) => row.field_count === keyCount && row.total_cards > 0)
    .map((row) => ({
      date: isoDate(row.snapshot_date),
      value: row.filled_cells / (row.total_cards * keyCount),
    }))
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-SPARK_DAYS);
}

function seriesPointsFromRows(rows, brandId, field, asOf, days, keyFields) {
  const start = addIsoDays(asOf, -(days - 1));
  const map = indexSnapshots(rows);
  const dates = field === 'key_avg'
    ? uniqueDatesForBrand(map, brandId, keyFields)
    : datesInMap(map, brandId, field);
  return dates
    .filter((date) => date >= start && date <= asOf)
    .map((date) => {
      const point = field === 'key_avg'
        ? keyAvgPoint(map, date, brandId, keyFields)
        : getPoint(map, date, brandId, field);
      if (!point) return null;
      return {
        date,
        filled: point.filled,
        cards: point.cards,
        coverage: coverageRatio(point),
      };
    })
    .filter(Boolean);
}

function topBrandsFromFieldRows(rows, asOf, baselineDate, field) {
  const map = indexSnapshots(rows);
  const brands = new Map();
  for (const row of rows || []) {
    if (!row.brand_id) continue;
    if (!brands.has(row.brand_id)) brands.set(row.brand_id, row.brand_name || null);
    if (row.brand_name) brands.set(row.brand_id, row.brand_name);
  }
  const ranked = [];
  for (const [brandId, brandName] of brands) {
    const current = getPoint(map, asOf, brandId, field);
    if (!current) continue;
    const baseline = getPoint(map, baselineDate, brandId, field);
    const deltaFilled = baseline ? current.filled - baseline.filled : current.filled;
    ranked.push({
      brandId,
      brandName: brandName || current.brandName,
      deltaFilled,
      coverage: coverageRatio(current),
      cards: current.cards,
    });
  }
  ranked.sort((a, b) => b.deltaFilled - a.deltaFilled);
  return ranked.slice(0, 5);
}

function topBrandsFromTrend(trendRows, asOf, baselineDate, keyCount) {
  const byBrand = new Map();
  for (const row of trendRows) {
    if (!row.brand_id || row.field_count !== keyCount) continue;
    const date = isoDate(row.snapshot_date);
    if (date !== asOf && date !== baselineDate) continue;
    if (!byBrand.has(row.brand_id)) byBrand.set(row.brand_id, { brandName: row.brand_name || null });
    const entry = byBrand.get(row.brand_id);
    if (row.brand_name) entry.brandName = row.brand_name;
    entry[date === asOf ? 'current' : 'baseline'] = row;
  }
  const ranked = [];
  for (const [brandId, entry] of byBrand) {
    if (!entry.current) continue;
    const currentFilled = entry.current.filled_cells;
    const deltaFilled = entry.baseline ? currentFilled - entry.baseline.filled_cells : currentFilled;
    const cards = entry.current.total_cards;
    ranked.push({
      brandId,
      brandName: entry.brandName,
      deltaFilled,
      coverage: cards > 0 ? currentFilled / (cards * keyCount) : null,
      cards,
    });
  }
  ranked.sort((a, b) => b.deltaFilled - a.deltaFilled);
  return ranked.slice(0, 5);
}

function buildSeries({
  rows,
  trend,
  field,
  brandId = null,
  days = SPARK_DAYS,
  globalDates,
  period = 90,
}) {
  const windowInfo = resolveBaseline(globalDates || [], period);
  const asOf = windowInfo.asOf;
  const keyFields = coverageKeyFieldKeys();
  if (!asOf) {
    return { field, brandId, asOf: null, points: [], topBrands: [] };
  }
  const points = field === 'key_avg'
    ? asTrendArray(trend)
      .filter((row) => (row.brand_id || null) === (brandId || null))
      .filter((row) => row.field_count === keyFields.length)
      .filter((row) => {
        const date = isoDate(row.snapshot_date);
        return date >= addIsoDays(asOf, -(days - 1)) && date <= asOf;
      })
      .map((row) => ({
        date: isoDate(row.snapshot_date),
        filled: row.filled_cells,
        cards: row.total_cards,
        coverage: row.total_cards > 0 ? row.filled_cells / (row.total_cards * keyFields.length) : null,
      }))
      .sort((a, b) => a.date.localeCompare(b.date))
    : seriesPointsFromRows(rows, brandId, field, asOf, days, keyFields);

  let topBrands = [];
  if (!brandId) {
    topBrands = field === 'key_avg'
      ? topBrandsFromTrend(asTrendArray(trend), asOf, windowInfo.baselineDate, keyFields.length)
      : topBrandsFromFieldRows(rows, asOf, windowInfo.baselineDate, field);
  }
  return { field, brandId, asOf, points, topBrands };
}

function knownSeriesField(field) {
  if (SERIES_FIELDS.has(field)) return true;
  return Boolean(coverageFieldByKey(field));
}

async function fetchSnapshotPages(admin, apply) {
  const rows = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const from = page * PAGE_SIZE;
    let query = admin
      .from('catalog_spec_coverage_snapshots')
      .select('snapshot_date, brand_id, brand_name, field_key, total_cards, filled_cards, captured_at')
      .order('snapshot_date', { ascending: true })
      .order('field_key', { ascending: true });
    query = apply(query);
    const { data, error } = await query.range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    const batch = data || [];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) break;
  }
  return rows;
}

async function fetchGlobalTimeline(admin) {
  const rows = await fetchSnapshotPages(admin, (query) => query.is('brand_id', null).eq('field_key', 'key_any'));
  const dates = [...new Set(rows.map((row) => isoDate(row.snapshot_date)))].sort();
  const latest = [...rows].sort((a, b) => isoDate(b.snapshot_date).localeCompare(isoDate(a.snapshot_date)))[0];
  return {
    dates,
    capturedAt: latest?.captured_at || null,
    asOf: dates.length ? dates[dates.length - 1] : null,
  };
}

function rangeFrom(asOf, baselineDate) {
  const sparkFrom = addIsoDays(asOf, -(SPARK_DAYS + TOLERANCE_DAYS));
  if (baselineDate && baselineDate < sparkFrom) return baselineDate;
  return sparkFrom;
}

async function loadSummary(admin, period, now = new Date()) {
  const timeline = await fetchGlobalTimeline(admin);
  if (!timeline.asOf) return emptySummary(period);
  const windowInfo = resolveBaseline(timeline.dates, period);
  const from = rangeFrom(timeline.asOf, windowInfo.baselineDate);
  const keys = [...coverageKeyFieldKeys(), 'key_any', 'key_all'];
  const rows = await fetchSnapshotPages(admin, (query) => query
    .is('brand_id', null)
    .gte('snapshot_date', from)
    .lte('snapshot_date', timeline.asOf)
    .in('field_key', keys));
  return buildSummary({
    rows,
    globalDates: timeline.dates,
    period,
    now,
    capturedAt: timeline.capturedAt,
  });
}

async function loadBrands(admin, { period, minCards, sort, dir, now = new Date() }) {
  const timeline = await fetchGlobalTimeline(admin);
  if (!timeline.asOf) {
    return buildBrandRows({
      rows: [],
      trend: [],
      globalDates: [],
      period,
      minCards,
      sort,
      dir,
      now,
    });
  }
  const windowInfo = resolveBaseline(timeline.dates, period);
  const dates = [timeline.asOf];
  if (windowInfo.baselineDate && windowInfo.baselineDate !== timeline.asOf) {
    dates.push(windowInfo.baselineDate);
  }
  const keys = [...coverageKeyFieldKeys(), 'key_any', 'key_all'];
  const rows = await fetchSnapshotPages(admin, (query) => query
    .not('brand_id', 'is', null)
    .in('snapshot_date', dates)
    .in('field_key', keys));
  const { data, error } = await admin.rpc('catalog_spec_coverage_key_trend', {
    p_key_fields: coverageKeyFieldKeys(),
    p_from: addIsoDays(timeline.asOf, -(SPARK_DAYS - 1)),
    p_to: timeline.asOf,
  });
  if (error) throw error;
  return buildBrandRows({
    rows,
    trend: data,
    globalDates: timeline.dates,
    period,
    minCards,
    sort,
    dir,
    capturedAt: timeline.capturedAt,
    now,
  });
}

async function loadFields(admin, { period, brandId, sort, dir, now = new Date() }) {
  const timeline = await fetchGlobalTimeline(admin);
  if (!timeline.asOf) {
    return buildFieldRows({
      rows: [],
      globalDates: [],
      period,
      brandId,
      sort,
      dir,
      now,
    });
  }
  const windowInfo = resolveBaseline(timeline.dates, period);
  const from = rangeFrom(timeline.asOf, windowInfo.baselineDate);
  const rows = await fetchSnapshotPages(admin, (query) => {
    let next = query
      .in('field_key', coverageFieldKeys())
      .gte('snapshot_date', from)
      .lte('snapshot_date', timeline.asOf);
    next = brandId ? next.eq('brand_id', brandId) : next.is('brand_id', null);
    return next;
  });
  return buildFieldRows({
    rows,
    globalDates: timeline.dates,
    period,
    brandId,
    sort,
    dir,
    capturedAt: timeline.capturedAt,
    now,
  });
}

async function loadSeries(admin, { field, brandId, days, period = 90 }) {
  const timeline = await fetchGlobalTimeline(admin);
  if (!timeline.asOf) {
    return buildSeries({ rows: [], trend: [], field, brandId, days, globalDates: [], period });
  }
  const windowInfo = resolveBaseline(timeline.dates, 90);
  const seriesFrom = addIsoDays(timeline.asOf, -(days - 1));
  const from = windowInfo.baselineDate && windowInfo.baselineDate < seriesFrom
    ? windowInfo.baselineDate
    : seriesFrom;
  if (field === 'key_avg') {
    const { data, error } = await admin.rpc('catalog_spec_coverage_key_trend', {
      p_key_fields: coverageKeyFieldKeys(),
      p_from: from,
      p_to: timeline.asOf,
    });
    if (error) throw error;
    return buildSeries({
      rows: [],
      trend: data,
      field,
      brandId,
      days,
      globalDates: timeline.dates,
      period,
    });
  }
  const rows = await fetchSnapshotPages(admin, (query) => {
    let next = query.eq('field_key', field).gte('snapshot_date', from).lte('snapshot_date', timeline.asOf);
    if (brandId) next = next.eq('brand_id', brandId);
    return next;
  });
  return buildSeries({
    rows,
    trend: [],
    field,
    brandId,
    days,
    globalDates: timeline.dates,
    period,
  });
}

async function captureCatalogSpecCoverage(admin) {
  const { data, error } = await admin.rpc('catalog_spec_coverage_capture', {
    p_fields: coverageFieldKeys(),
    p_key_fields: coverageKeyFieldKeys(),
  });
  if (error) {
    const err = new Error(error.message || 'Error al capturar la cobertura');
    err.status = 500;
    throw err;
  }
  const rows = typeof data === 'number' ? data : Number(data);
  return { ok: true, rows: Number.isFinite(rows) ? rows : 0 };
}

module.exports = {
  PERIODS,
  TOLERANCE_DAYS,
  SPARK_DAYS,
  STALE_MS,
  DEFAULT_MIN_CARDS,
  BRAND_SORTS,
  FIELD_SORTS,
  parsePeriod,
  parseMinCards,
  parseDays,
  parseDir,
  isUuid,
  addIsoDays,
  daysBetween,
  resolveBaseline,
  deltaBetween,
  deltaForNew,
  buildSummary,
  buildBrandRows,
  buildFieldRows,
  buildSeries,
  knownSeriesField,
  loadSummary,
  loadBrands,
  loadFields,
  loadSeries,
  captureCatalogSpecCoverage,
  coverageRatio,
};
