const request = require('supertest');
const app = require('../../server');

const tags = '[smartrace:ingest]';
const origin = 'http://localhost';
const headers = 'content-type,x-requested-with';
const token = 'dummy-token-not-for-logs';
const path = `/api/sync/smartrace/${token}`;
const originalLogSetting = process.env.SMARTRACE_LOG;

function preflight(url) {
  return request(app)
    .options(url)
    .set('Origin', origin)
    .set('Access-Control-Request-Method', 'POST')
    .set('Access-Control-Request-Headers', headers);
}

describe('SmartRace preflight logging', () => {
  let log;
  const ingestEntries = () => log.mock.calls.filter(([tag]) => tag === tags);

  beforeEach(() => {
    delete process.env.SMARTRACE_LOG;
    log = jest.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    log.mockRestore();
    if (originalLogSetting === undefined) delete process.env.SMARTRACE_LOG;
    else process.env.SMARTRACE_LOG = originalLogSetting;
  });

  it('logs one OPTIONS result without changing the existing CORS policy or exposing the token', async () => {
    const response = await preflight(path).expect(204);
    const neighboringRoute = await preflight('/api/sync/timings').expect(204);

    expect(response.headers['access-control-allow-origin']).toBe(origin);
    expect(response.headers['access-control-allow-methods']).toBe(
      neighboringRoute.headers['access-control-allow-methods'],
    );
    expect(response.headers['access-control-allow-headers']).toBe(
      neighboringRoute.headers['access-control-allow-headers'],
    );
    expect(response.headers['access-control-allow-headers'].toLowerCase()).not.toContain('x-requested-with');
    expect(ingestEntries()).toEqual([[tags, JSON.stringify({
      method: 'OPTIONS',
      status: 204,
      origin,
      acrh: headers,
    })]]);
    expect(JSON.stringify(ingestEntries())).not.toContain(token);
  });

  it('does not log the preflight when SMARTRACE_LOG is off', async () => {
    process.env.SMARTRACE_LOG = 'off';
    await preflight(path).expect(204);
    expect(ingestEntries()).toEqual([]);
  });

  it('does not log similarly prefixed routes', async () => {
    await preflight('/api/sync/smartrace-other').expect(204);
    expect(ingestEntries()).toEqual([]);
  });
});
