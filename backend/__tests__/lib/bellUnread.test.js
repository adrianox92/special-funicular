const {
  getBellUnreadCount,
  invalidateBellUnread,
  unreadBaselineMs,
  countPublishedAfter,
  resetBellUnreadCaches,
} = require('../../lib/bellUnread');

function fakeDb({
  lastSeen = null,
  published = [],
  watchCount = 0,
  noticeCount = 0,
} = {}) {
  const calls = [];
  return {
    calls,
    from(table) {
      calls.push(table);
      const api = {
        select() { return api; },
        eq() { return api; },
        not() { return api; },
        lte() { return api; },
        is() { return api; },
        maybeSingle: async () => ({ data: lastSeen ? { last_seen_at: lastSeen } : null, error: null }),
        then(onFulfilled, onRejected) {
          if (table === 'changelog_entries') {
            return Promise.resolve({
              data: published.map((published_at) => ({ published_at })),
              error: null,
            }).then(onFulfilled, onRejected);
          }
          if (table === 'catalog_price_watches') {
            return Promise.resolve({ count: watchCount, error: null }).then(onFulfilled, onRejected);
          }
          if (table === 'catalog_price_watch_notices') {
            return Promise.resolve({ count: noticeCount, error: null }).then(onFulfilled, onRejected);
          }
          return Promise.resolve({ data: [], error: null }).then(onFulfilled, onRejected);
        },
      };
      return api;
    },
  };
}

describe('bellUnread', () => {
  afterEach(() => resetBellUnreadCaches());

  test('baseline usa last_seen o el máximo entre alta y 90 días', () => {
    const now = Date.parse('2026-12-09T12:00:00.000Z');
    expect(unreadBaselineMs({ last_seen_at: '2026-12-01T00:00:00.000Z' }, '2020-01-01', now))
      .toBe(Date.parse('2026-12-01T00:00:00.000Z'));
    const created = Date.parse('2026-12-08T00:00:00.000Z');
    expect(unreadBaselineMs(null, created, now)).toBe(created);
  });

  test('cuenta publicaciones en el intervalo', () => {
    const now = Date.parse('2026-12-09T12:00:00.000Z');
    const baseline = Date.parse('2026-12-01T00:00:00.000Z');
    expect(countPublishedAfter([
      '2026-11-01T00:00:00.000Z',
      '2026-12-02T00:00:00.000Z',
      '2026-12-09T11:00:00.000Z',
    ], baseline, now)).toBe(2);
  });

  test('suma changelog y avisos y cachea por usuario', async () => {
    const db = fakeDb({
      lastSeen: '2026-12-01T00:00:00.000Z',
      published: ['2026-12-02T00:00:00.000Z', '2026-12-08T00:00:00.000Z'],
      watchCount: 1,
      noticeCount: 3,
    });
    const first = await getBellUnreadCount({
      db,
      userId: 'user-1',
      userCreatedAt: '2020-01-01T00:00:00.000Z',
      now: Date.parse('2026-12-09T12:00:00.000Z'),
    });
    expect(first).toEqual({ count: 5, changelog: 2, notices: 3 });
    const before = db.calls.length;
    const second = await getBellUnreadCount({
      db,
      userId: 'user-1',
      now: Date.parse('2026-12-09T12:00:00.000Z'),
    });
    expect(second).toEqual(first);
    expect(db.calls.length).toBe(before);
  });

  test('sin búsquedas no consulta avisos', async () => {
    const db = fakeDb({
      published: ['2026-12-02T00:00:00.000Z'],
      watchCount: 0,
      noticeCount: 99,
    });
    const out = await getBellUnreadCount({
      db,
      userId: 'user-2',
      userCreatedAt: '2020-01-01T00:00:00.000Z',
      now: Date.parse('2026-12-09T12:00:00.000Z'),
    });
    expect(out.notices).toBe(0);
    expect(db.calls).not.toContain('catalog_price_watch_notices');
  });

  test('invalidate fuerza a recalcular', async () => {
    const db = fakeDb({
      published: ['2026-12-02T00:00:00.000Z'],
      watchCount: 0,
    });
    await getBellUnreadCount({
      db,
      userId: 'user-3',
      now: Date.parse('2026-12-09T12:00:00.000Z'),
    });
    invalidateBellUnread('user-3');
    const after = db.calls.length;
    await getBellUnreadCount({
      db,
      userId: 'user-3',
      now: Date.parse('2026-12-09T12:00:00.000Z'),
    });
    expect(db.calls.length).toBeGreaterThan(after);
  });
});
