const {
  PROFILE_SECTIONS,
  resolveSections,
  mergeSections,
  resolveVehicleVisibility,
  buildVehicleVisibilityMap,
  sanitizeVehicleSettings,
  cleanText,
  selectUpcomingCompetitions,
} = require('../../lib/pilotProfileVisibility');

describe('pilotProfileVisibility', () => {
  test('resolveSections: todo visible por defecto y descarta claves desconocidas', () => {
    const out = resolveSections({ palmares: false, foo: true });
    expect(Object.keys(out)).toEqual(PROFILE_SECTIONS);
    expect(out.palmares).toBe(false);
    expect(out.collection).toBe(true);
    expect(out.foo).toBeUndefined();
    expect(resolveSections(null).compare).toBe(true);
  });

  test('mergeSections aplica solo las claves enviadas', () => {
    const merged = mergeSections({ palmares: false }, { compare: false, hacker: true });
    expect(merged.palmares).toBe(false);
    expect(merged.compare).toBe(false);
    expect(merged.best_times).toBe(true);
    expect(merged.hacker).toBeUndefined();
  });

  test('resolveVehicleVisibility usa los valores por defecto del perfil si no hay fila', () => {
    expect(resolveVehicleVisibility({}, undefined)).toEqual({ visible: true, show_timings: true, customized: false });
    expect(resolveVehicleVisibility({ vehicles_default_visible: false }, undefined)).toEqual({
      visible: false,
      show_timings: false,
      customized: false,
    });
    expect(
      resolveVehicleVisibility({ vehicles_default_show_timings: false }, undefined).show_timings,
    ).toBe(false);
  });

  test('un vehículo oculto nunca muestra tiempos', () => {
    expect(resolveVehicleVisibility({}, { visible: false, show_timings: true })).toEqual({
      visible: false,
      show_timings: false,
      customized: true,
    });
  });

  test('buildVehicleVisibilityMap combina filas y valores por defecto', () => {
    const map = buildVehicleVisibilityMap(
      { vehicles_default_visible: false },
      [{ id: 'a' }, { id: 'b' }],
      [{ vehicle_id: 'a', visible: true, show_timings: false }],
    );
    expect(map.get('a')).toEqual({ visible: true, show_timings: false, customized: true });
    expect(map.get('b').visible).toBe(false);
  });

  test('sanitizeVehicleSettings ignora vehículos ajenos y duplicados', () => {
    const out = sanitizeVehicleSettings(
      [
        { vehicle_id: 'mine', visible: true, show_timings: false },
        { vehicle_id: 'mine', visible: false },
        { vehicle_id: 'other', visible: true },
        { vehicle_id: 'hidden', visible: false, show_timings: true },
      ],
      new Set(['mine', 'hidden']),
    );
    expect(out).toEqual([
      { vehicle_id: 'mine', visible: true, show_timings: false },
      { vehicle_id: 'hidden', visible: false, show_timings: false },
    ]);
    expect(sanitizeVehicleSettings('nope', new Set())).toEqual([]);
  });

  test('cleanText recorta y vacía a null', () => {
    expect(cleanText(undefined, 5)).toBeUndefined();
    expect(cleanText('   ', 5)).toBeNull();
    expect(cleanText('  abcdefgh ', 5)).toBe('abcde');
  });

  test('selectUpcomingCompetitions: en curso primero, luego por fecha, sin pasadas ni ocultas', () => {
    const items = [
      { id: '1', name: 'Sin fecha', status: 'published', event_date: null },
      { id: '2', name: 'Pasada', status: 'published', event_date: '2026-01-01' },
      { id: '3', name: 'Marzo', status: 'published', event_date: '2027-03-01' },
      { id: '4', name: 'Enero', status: 'published', event_date: '2027-01-10' },
      { id: '5', name: 'Ahora', status: 'running', event_date: '2026-01-01' },
      { id: '6', name: 'Borrador', status: 'draft', event_date: '2027-01-01' },
      { id: '7', name: 'Cerrada', status: 'closed', event_date: '2027-01-01' },
      { id: '8', name: 'Oculta', status: 'published', event_date: '2027-01-01' },
    ];
    const out = selectUpcomingCompetitions(items, { today: '2026-12-18', hiddenIds: ['8'] });
    expect(out.map((c) => c.name)).toEqual(['Ahora', 'Enero', 'Marzo', 'Sin fecha']);
  });
});
