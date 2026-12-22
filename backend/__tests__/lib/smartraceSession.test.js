const {
  normalizeSmartRaceEvent,
  mapSessionType,
  laptimeMsFromLapData,
  buildCarsFromLapEvents,
  carToSyncBody,
  planEvent,
  shouldCloseStale,
  suggestVehiclesForCar,
  SESSION_IDLE_TIMEOUT_MS,
} = require('../../lib/smartraceSession');

function lapEvent(controller, lap, ms, t, car = {}) {
  return {
    controller_id: String(controller),
    lap,
    event_time_ms: t,
    payload: {
      event_type: 'ui.lap_update',
      event_data: {
        controller_id: controller,
        lap,
        laptime_raw: ms,
        car_data: { id: car.id ?? controller * 10, name: car.name ?? `Coche ${controller}` },
        driver_data: { name: car.driver ?? `Piloto ${controller}` },
      },
    },
  };
}

describe('normalizeSmartRaceEvent', () => {
  it('normaliza un ui.lap_update', () => {
    const r = normalizeSmartRaceEvent({
      time: 1684769957969,
      event_type: 'ui.lap_update',
      event_data: { controller_id: 2, lap: 7, laptime_raw: 8123 },
    });
    expect(r.ok).toBe(true);
    expect(r.event).toMatchObject({ event_type: 'ui.lap_update', event_time_ms: 1684769957969, controller_id: '2', lap: 7 });
  });

  it('convierte time en segundos a ms y usa ahora si falta', () => {
    expect(normalizeSmartRaceEvent({ time: 1684769957, event_type: 'ui.reset' }).event.event_time_ms).toBe(1684769957000);
    expect(normalizeSmartRaceEvent({ event_type: 'ui.reset' }, 42).event.event_time_ms).toBe(42);
  });

  it('rechaza cuerpos sin event_type', () => {
    expect(normalizeSmartRaceEvent({ time: 1 }).ok).toBe(false);
    expect(normalizeSmartRaceEvent([]).ok).toBe(false);
    expect(normalizeSmartRaceEvent(null).ok).toBe(false);
  });
});

describe('mapSessionType', () => {
  it('race → HEAT, resto → TRAINING', () => {
    expect(mapSessionType('race')).toBe('HEAT');
    expect(mapSessionType('qualifying')).toBe('TRAINING');
    expect(mapSessionType('training')).toBe('TRAINING');
    expect(mapSessionType(null)).toBe('TRAINING');
  });
});

describe('laptimeMsFromLapData', () => {
  it('usa laptime_raw y si no, laptime formateado', () => {
    expect(laptimeMsFromLapData({ laptime_raw: 8123 })).toBe(8123);
    expect(laptimeMsFromLapData({ laptime: '0:08.123' })).toBe(8123);
    expect(laptimeMsFromLapData({ laptime: '8.5' })).toBe(8500);
    expect(laptimeMsFromLapData({})).toBeNull();
  });
});

describe('buildCarsFromLapEvents', () => {
  it('agrupa por mando, quita duplicados y vueltas imposibles', () => {
    const events = [
      lapEvent(1, 1, 8200, 1000),
      lapEvent(2, 1, 9100, 1100),
      lapEvent(1, 2, 8000, 2000),
      lapEvent(1, 2, 7000, 2001), // duplicada (misma vuelta): gana la primera
      lapEvent(1, 3, 100, 3000), // demasiado corta
      lapEvent(2, 2, 9000, 3100),
    ];
    const cars = buildCarsFromLapEvents(events);
    expect(cars).toHaveLength(2);
    const c1 = cars.find((c) => c.controller_id === '1');
    expect(c1).toMatchObject({ laps: 2, best_lap_ms: 8000, total_ms: 16200, external_car_id: 'id:10', external_name: 'Coche 1', driver_name: 'Piloto 1' });
    expect(cars[0].controller_id).toBe('1'); // ordenados por mejor vuelta
  });

  it('excluye mandos retirados de la sesión', () => {
    const cars = buildCarsFromLapEvents([lapEvent(1, 1, 8000, 1), lapEvent(3, 1, 8000, 2)], { removedControllers: ['3'] });
    expect(cars.map((c) => c.controller_id)).toEqual(['1']);
  });

  it('sin car_data.id usa el nombre como identidad', () => {
    const ev = lapEvent(4, 1, 8000, 1);
    delete ev.payload.event_data.car_data.id;
    ev.payload.event_data.car_data.name = 'Porsche 911 RSR';
    expect(buildCarsFromLapEvents([ev])[0].external_car_id).toBe('name:porsche 911 rsr');
  });
});

describe('carToSyncBody', () => {
  it('construye el cuerpo de /api/sync/timings', () => {
    const body = carToSyncBody(
      { lap_times: [{ lap: 1, ms: 8200 }, { lap: 2, ms: 8000 }] },
      { vehicleId: 'v1', circuitName: 'Mi pista', sessionType: 'race', startedAt: '2026-12-20T18:00:00Z' },
    );
    expect(body).toMatchObject({
      vehicle_id: 'v1',
      laps: 2,
      best_lap_time: '00:08.000',
      total_time: '00:16.200',
      average_time: '00:08.100',
      best_lap_timestamp: 8,
      total_time_timestamp: 16.2,
      timing_date: '2026-12-20',
      session_type: 'HEAT',
      circuit: 'Mi pista',
      recorded_from: 'smartrace',
    });
    expect(body.lap_times[1]).toEqual({ lap_number: 2, time_seconds: 8, time_text: '00:08.000' });
  });

  it('prefiere circuit_id si existe', () => {
    const body = carToSyncBody({ lap_times: [{ lap: 1, ms: 8000 }] }, { vehicleId: 'v', circuitId: 'c1', circuitName: 'x' });
    expect(body.circuit_id).toBe('c1');
    expect(body.circuit).toBeUndefined();
  });
});

describe('planEvent', () => {
  const open = (over = {}) => ({ status: 'open', last_event_at_ms: 1000, lap_count: 3, track_name: 'A', ...over });

  it('ui.lap_update sin sesión abre una de entrenamiento', () => {
    expect(planEvent(null, { event_type: 'ui.lap_update', event_time_ms: 1, event_data: {} })).toEqual([
      { type: 'open', sessionType: 'training' },
      { type: 'attach' },
    ]);
  });

  it('event.start cierra la anterior y abre con su tipo', () => {
    expect(planEvent(open(), { event_type: 'event.start', event_time_ms: 2000, event_data: { type: 'race', laps: '20' } })).toEqual([
      { type: 'close', reason: 'new_event' },
      { type: 'open', sessionType: 'race' },
      { type: 'attach' },
    ]);
  });

  it('ui.reset cierra', () => {
    expect(planEvent(open(), { event_type: 'ui.reset', event_time_ms: 2000, event_data: {} })).toEqual([
      { type: 'close', reason: 'reset' },
    ]);
  });

  it('change_status ended marca closing y event.end cierra con resultado', () => {
    expect(planEvent(open(), { event_type: 'event.change_status', event_time_ms: 2000, event_data: { old: 'running', new: 'ended' } }))
      .toEqual([{ type: 'attach' }, { type: 'mark_closing' }]);
    const actions = planEvent(open({ status: 'closing' }), { event_type: 'event.end', event_time_ms: 2100, event_data: { type: 'race', result: { 1: {} } } });
    expect(actions.map((a) => a.type)).toEqual(['attach', 'set_result', 'close']);
  });

  it('una vuelta tras closing cierra la anterior y abre otra', () => {
    const actions = planEvent(open({ status: 'closing' }), { event_type: 'ui.lap_update', event_time_ms: 2000, event_data: {} });
    expect(actions).toEqual([
      { type: 'close', reason: 'status_ended' },
      { type: 'open', sessionType: 'training' },
      { type: 'attach' },
    ]);
  });

  it('cierra por inactividad antes de aplicar el evento', () => {
    const actions = planEvent(open(), { event_type: 'ui.lap_update', event_time_ms: 1000 + SESSION_IDLE_TIMEOUT_MS + 1, event_data: {} });
    expect(actions[0]).toEqual({ type: 'close', reason: 'timeout' });
  });

  it('cambio de circuito con vueltas cierra la sesión', () => {
    const actions = planEvent(open(), { event_type: 'util.set_active_track', event_time_ms: 1500, event_data: { name: 'B' } });
    expect(actions).toEqual([{ type: 'close', reason: 'track_changed' }, { type: 'set_track', name: 'B' }]);
  });
});

describe('shouldCloseStale', () => {
  it('open tras 15 min, closing tras 2 min', () => {
    expect(shouldCloseStale({ status: 'open', last_event_at_ms: 0 }, 14 * 60 * 1000)).toBe(false);
    expect(shouldCloseStale({ status: 'open', last_event_at_ms: 0 }, 16 * 60 * 1000)).toBe(true);
    expect(shouldCloseStale({ status: 'closing', last_event_at_ms: 0 }, 3 * 60 * 1000)).toBe(true);
  });
});

describe('suggestVehiclesForCar', () => {
  const garage = [
    { id: 'a', manufacturer: 'Porsche', model: '911 GT3 RSR' },
    { id: 'b', manufacturer: 'Ferrari', model: '488 GTE' },
    { id: 'c', manufacturer: 'Porsche', model: '956' },
  ];

  it('ordena por coincidencia de marca y modelo', () => {
    const s = suggestVehiclesForCar({ external_name: 'Porsche 911 RSR #92' }, garage);
    expect(s[0].vehicle_id).toBe('a');
    expect(s.map((x) => x.vehicle_id)).not.toContain('b');
  });

  it('descarta coincidencias débiles frente a la mejor', () => {
    const cars = [
      { id: 'aston', manufacturer: 'Carrera', model: 'Aston Martin Vantage GT3 "Optimum Motorsport, No.96"' },
      { id: 'mcl1', manufacturer: 'Carrera', model: 'McLaren 720S GT3 "Dörr Motorsport, No.85" DTM 2024' },
      { id: 'mcl2', manufacturer: 'Carrera', model: 'McLaren 720S GT3 "Dörr Motorsport, No.85" DTM 2024' },
    ];
    const s = suggestVehiclesForCar({ external_name: 'Aston Martin Vantage GT3 "Optimum Motorsport, No.96"' }, cars);
    expect(s.map((x) => x.vehicle_id)).toEqual(['aston']);
  });

  it('sin nombre no sugiere nada', () => {
    expect(suggestVehiclesForCar({ external_name: null }, garage)).toEqual([]);
  });
});
