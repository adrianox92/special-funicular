const { normalizeRoute, createRouteTracker, createMemoryReporter } = require('../../lib/memoryMonitor');

describe('memoryMonitor', () => {
  test('normalizeRoute agrupa ids y descarta la query', () => {
    expect(
      normalizeRoute('POST', '/api/vehicles/848f35df-fa96-4a04-ae50-09211c6f6e48/timings?x=1'),
    ).toBe('POST /api/vehicles/:id/timings');
    expect(normalizeRoute('GET', '/api/catalog/123/images')).toBe('GET /api/catalog/:n/images');
  });

  test('el tracker cuenta rutas, pico simultáneo y se reinicia en drain', () => {
    const tracker = createRouteTracker();
    const listeners = [];
    const mkRes = () => ({ on: (ev, fn) => listeners.push({ ev, fn }) });
    const next = jest.fn();

    tracker.middleware({ method: 'GET', originalUrl: '/a/1' }, mkRes(), next);
    tracker.middleware({ method: 'GET', originalUrl: '/a/2' }, mkRes(), next);
    listeners.filter((l) => l.ev === 'finish').forEach((l) => l.fn());

    const first = tracker.drain();
    expect(first.topRoutes).toEqual([['GET /a/:n', 2]]);
    expect(first.peakInFlight).toBe(2);
    expect(first.inFlightNow).toBe(0);
    expect(tracker.drain().topRoutes).toEqual([]);
  });

  test('el reporter añade topRoutes solo con salto o RSS alto', () => {
    const tracker = createRouteTracker();
    const quiet = createMemoryReporter(tracker, { rssJumpMb: 100000, rssHighMb: 100000 });
    const line = quiet(3, 10);
    expect(line.topRoutes).toBeUndefined();
    expect(line).toEqual(expect.objectContaining({ rss: expect.any(Number), external: expect.any(Number) }));

    const loud = createMemoryReporter(tracker, { rssJumpMb: 100000, rssHighMb: 1 });
    expect(loud(3, 10).topRoutes).toEqual([]);
  });
});
