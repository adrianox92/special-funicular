const express = require('express');
const request = require('supertest');
const { createMemoryPostgrest } = require('../helpers/memoryPostgrest');

const USER = '11111111-1111-4111-8111-111111111111';
const VEHICLE = '22222222-2222-4222-8222-222222222222';

let mockMem;
const mockInserted = [];

jest.mock('../../lib/supabaseClients', () => ({
  getServiceClient: () => mockMem,
  getAnonClient: () => mockMem,
}));
jest.mock('../../middleware/auth', () => (req, _res, next) => {
  req.user = { id: USER };
  next();
});
jest.mock('../../lib/vehicleTimingInsert', () => ({
  insertVehicleTimingFromSyncBody: jest.fn(async (_sb, userId, body, opts) => {
    mockInserted.push({ userId, body, opts });
    return { success: true, finalTiming: { id: `timing-${mockInserted.length}` }, previousBestLapSeconds: null, syncMeta: {} };
  }),
}));
jest.mock('../../lib/circuitResolver', () => ({
  findOrCreateCircuit: jest.fn(async (_sb, _uid, name) => ({ circuit: { id: `circuit-${name}`, name } })),
}));
jest.mock('../../lib/notifier', () => ({ sendTimingNotification: jest.fn(async () => {}) }));

const { ingestRouter, accountRouter } = require('../../routes/smartrace');
const { processUserEvents } = require('../../lib/smartraceIngest');

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/sync/smartrace', ingestRouter);
  app.use('/api/integrations/smartrace', accountRouter);
  return app;
}

const T0 = Date.UTC(2026, 11, 20, 18, 0, 0);
const lap = (controller, n, ms, t, carId, carName) => ({
  time: t,
  event_type: 'ui.lap_update',
  event_data: {
    controller_id: controller,
    lap: n,
    laptime_raw: ms,
    laptime: `0:0${(ms / 1000).toFixed(3)}`,
    car_data: { id: carId, name: carName, image: 'cdvfile://localhost/x.png' },
    driver_data: { name: `Piloto ${controller}` },
  },
});

let clock;
let nowSpy;
const advance = (ms) => { clock += ms; };

beforeEach(() => {
  clock = T0;
  nowSpy = jest.spyOn(Date, 'now').mockImplementation(() => clock);
  mockInserted.length = 0;
  mockMem = createMemoryPostgrest({
    vehicles: [{ id: VEHICLE, user_id: USER, manufacturer: 'Porsche', model: '911 GT3 RSR', reference: 'C1' }],
  });
});

afterEach(() => nowSpy.mockRestore());

async function connect(app) {
  const res = await request(app).post('/api/integrations/smartrace/token').send({});
  expect(res.status).toBe(201);
  return res.body.url.split('/').pop();
}

describe('SmartRace: token', () => {
  it('crea, rota y revoca el token', async () => {
    const app = buildApp();
    const first = await connect(app);
    expect(first).toMatch(/^sr_/);
    const second = await connect(app);
    expect(second).not.toBe(first);

    const old = await request(app).post(`/api/sync/smartrace/${first}`).send({ time: T0, event_type: 'ui.reset' });
    expect(old.status).toBe(404);

    const ok = await request(app).get(`/api/sync/smartrace/${second}`);
    expect(ok.status).toBe(200);

    await request(app).delete('/api/integrations/smartrace/token');
    const status = await request(app).get('/api/integrations/smartrace');
    expect(status.body.connected).toBe(false);
  });

  it('rechaza tokens con formato raro sin tocar la BD', async () => {
    const res = await request(buildApp()).post('/api/sync/smartrace/nope').send({ event_type: 'ui.reset' });
    expect(res.status).toBe(404);
  });
});

describe('SmartRace: ingesta y sesiones', () => {
  it('carrera completa: guarda el coche vinculado y deja pendiente el resto', async () => {
    const app = buildApp();
    const token = await connect(app);
    const post = (body, type = 'application/json') =>
      request(app).post(`/api/sync/smartrace/${token}`).set('Content-Type', type).send(typeof body === 'string' ? body : JSON.stringify(body));

    // Vínculo previo del coche id 7 con el Porsche del garaje.
    mockMem.tables.external_vehicle_links = [{ id: 'l1', user_id: USER, source: 'smartrace', external_car_id: 'id:7', vehicle_id: VEHICLE }];

    const events = [
      { time: T0, event_type: 'util.set_active_track', event_data: { name: 'Pista de casa', length: 12.5 } },
      { time: T0 + 1000, event_type: 'event.start', event_data: { type: 'race', laps: '3' } },
      { time: T0 + 2000, event_type: 'event.change_status', event_data: { old: 'starting', new: 'running' } },
      lap(1, 1, 8200, T0 + 10000, 7, 'Porsche 911 RSR'),
      lap(2, 1, 9100, T0 + 11000, 9, 'Ferrari 488'),
      lap(1, 2, 8000, T0 + 18000, 7, 'Porsche 911 RSR'),
      lap(1, 2, 8000, T0 + 18000, 7, 'Porsche 911 RSR'), // reintento duplicado
      lap(2, 2, 9000, T0 + 20000, 9, 'Ferrari 488'),
      lap(1, 3, 8100, T0 + 26000, 7, 'Porsche 911 RSR'),
      { time: T0 + 27000, event_type: 'event.change_status', event_data: { old: 'running', new: 'ended' } },
      { time: T0 + 27500, event_type: 'event.end', event_data: { type: 'race', result: { 1: { controller_id: 1, laps: 3 } } } },
    ];
    for (const ev of events) {
      clock = Math.max(clock, ev.time);
      // text/plain también se acepta (SmartRace corre en un webview)
      const res = await post(ev, ev.event_type === 'ui.lap_update' ? 'text/plain' : 'application/json');
      expect(res.status).toBe(200);
    }
    advance(3000);
    await processUserEvents(mockMem, USER);

    expect(mockMem.tables.smartrace_events).toHaveLength(events.length - 1);
    const [session] = mockMem.tables.smartrace_sessions;
    expect(session).toMatchObject({ type: 'race', track_name: 'Pista de casa', status: 'pending', close_reason: 'event_end', circuit_id: 'circuit-Pista de casa' });

    expect(mockInserted).toHaveLength(1);
    expect(mockInserted[0].opts).toEqual({ recordedFrom: 'smartrace' });
    expect(mockInserted[0].body).toMatchObject({
      vehicle_id: VEHICLE,
      laps: 3,
      best_lap_time: '00:08.000',
      session_type: 'HEAT',
      circuit_id: 'circuit-Pista de casa',
      timing_date: '2026-12-20',
    });

    // Lista de pendientes con sugerencias
    const list = await request(app).get('/api/integrations/smartrace/sessions?status=pending');
    expect(list.status).toBe(200);
    expect(list.body.sessions).toHaveLength(1);
    const ferrari = list.body.sessions[0].cars.find((c) => c.external_car_id === 'id:9');
    expect(ferrari.status).toBe('pending');
    expect(ferrari.laps).toBe(2);

    // "No es mío" → la sesión queda importada
    const ign = await request(app).post(`/api/integrations/smartrace/cars/${ferrari.id}/ignore`);
    expect(ign.status).toBe(200);
    expect(mockMem.tables.smartrace_sessions[0].status).toBe('imported');
  });

  it('tanda libre sin event.end se cierra por inactividad y se empareja después', async () => {
    const app = buildApp();
    const token = await connect(app);
    for (const ev of [lap(3, 1, 7500, T0, 'x', 'Porsche 911 GT3'), lap(3, 2, 7400, T0 + 7500, 'x', 'Porsche 911 GT3')]) {
      clock = ev.time;
      await request(app).post(`/api/sync/smartrace/${token}`).send(ev);
    }
    advance(500);
    await processUserEvents(mockMem, USER);
    expect(mockMem.tables.smartrace_sessions[0].status).toBe('open');

    clock = T0 + 16 * 60 * 1000;
    await processUserEvents(mockMem, USER);
    const session = mockMem.tables.smartrace_sessions[0];
    expect(session).toMatchObject({ status: 'pending', close_reason: 'timeout', type: 'training' });
    expect(mockInserted).toHaveLength(0);

    const list = await request(app).get('/api/integrations/smartrace/sessions');
    const car = list.body.sessions[0].cars[0];
    expect(car.suggestions[0]).toBe(VEHICLE);

    const link = await request(app).post(`/api/integrations/smartrace/cars/${car.id}/link`).send({ vehicle_id: VEHICLE });
    expect(link.status).toBe(200);
    expect(mockInserted).toHaveLength(1);
    expect(mockInserted[0].body).toMatchObject({ session_type: 'TRAINING', laps: 2 });
    expect(mockMem.tables.smartrace_sessions[0].status).toBe('imported');
    expect(mockMem.tables.external_vehicle_links).toHaveLength(1);

    // La siguiente tanda con el mismo coche se guarda sola
    // El móvil va 3 h atrasado: no debe cerrar la sesión antes de tiempo.
    const skew = -3 * 60 * 60 * 1000;
    clock = T0 + 20 * 60 * 1000;
    await request(app).post(`/api/sync/smartrace/${token}`).send({ time: clock + skew, event_type: 'ui.reset' });
    clock += 60 * 1000;
    await request(app).post(`/api/sync/smartrace/${token}`).send(lap(3, 1, 7300, clock + skew, 'x', 'Porsche 911 GT3'));
    await processUserEvents(mockMem, USER);
    expect(mockMem.tables.smartrace_sessions[1].status).toBe('open');
    clock += 60 * 1000;
    await request(app).post(`/api/sync/smartrace/${token}`).send({ time: clock + skew, event_type: 'ui.reset' });
    await processUserEvents(mockMem, USER);
    expect(mockInserted).toHaveLength(2);
    expect(mockMem.tables.smartrace_sessions[1].status).toBe('imported');
  });

  it('JSON roto o sin event_type devuelve 400', async () => {
    const app = buildApp();
    const token = await connect(app);
    const bad = await request(app).post(`/api/sync/smartrace/${token}`).set('Content-Type', 'text/plain').send('{oops');
    expect(bad.status).toBe(400);
    const empty = await request(app).post(`/api/sync/smartrace/${token}`).send({ time: 1 });
    expect(empty.status).toBe(400);
  });
});
