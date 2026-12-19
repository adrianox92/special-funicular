'use strict';

const { parseEventInfo, syncClubCalendarEvent } = require('../../lib/competitionEventInfo');

describe('competitionEventInfo.parseEventInfo', () => {
  it('no toca nada si el body no trae los campos', () => {
    expect(parseEventInfo({ name: 'x' })).toEqual({ fields: {} });
  });

  it('normaliza fecha, hora y lugar', () => {
    const r = parseEventInfo({ event_date: '2027-01-15', start_time: '9:30', location: '  Club Slot Madrid ' });
    expect(r.error).toBeUndefined();
    expect(r.fields).toEqual({ event_date: '2027-01-15', start_time: '09:30:00', location: 'Club Slot Madrid' });
  });

  it('vacíos pasan a null', () => {
    const r = parseEventInfo({ event_date: '', start_time: '', location: '   ' });
    expect(r.fields).toEqual({ event_date: null, start_time: null, location: null });
  });

  it('rechaza fechas y horas inválidas', () => {
    expect(parseEventInfo({ event_date: '2027-02-30' }).error).toMatch(/Fecha/);
    expect(parseEventInfo({ event_date: '15/01/2027' }).error).toMatch(/Fecha/);
    expect(parseEventInfo({ event_date: '2027-01-15', start_time: '25:00' }).error).toMatch(/hora/i);
  });

  it('la hora necesita fecha (también la ya guardada)', () => {
    expect(parseEventInfo({ start_time: '10:00' }).error).toMatch(/fecha/);
    expect(parseEventInfo({ start_time: '10:00' }, { event_date: '2027-01-15' }).error).toBeUndefined();
  });

  it('quitar la fecha quita también la hora guardada', () => {
    const r = parseEventInfo({ event_date: null }, { event_date: '2027-01-15', start_time: '10:00:00' });
    expect(r.fields).toEqual({ event_date: null, start_time: null });
  });

  it('limita el lugar a 500 caracteres', () => {
    expect(parseEventInfo({ location: 'a'.repeat(501) }).error).toMatch(/500/);
  });
});

function fakeClient(existingRows) {
  const calls = [];
  const builder = (table) => {
    const q = {
      _op: 'select',
      select() { return q; },
      eq() { return q; },
      order() { return q; },
      limit() { return Promise.resolve({ data: existingRows, error: null }); },
      update(patch) { calls.push({ table, op: 'update', patch }); return { eq: () => Promise.resolve({ error: null }) }; },
      insert(row) { calls.push({ table, op: 'insert', row }); return Promise.resolve({ error: null }); },
    };
    return q;
  };
  return { from: builder, calls };
}

describe('competitionEventInfo.syncClubCalendarEvent', () => {
  const comp = { id: 'c1', club_id: 'club1', name: 'GP Invierno', event_date: '2027-01-15', start_time: '10:00:00', location: 'Pista' };

  it('no hace nada sin club o sin fecha', async () => {
    const client = fakeClient([]);
    await syncClubCalendarEvent(client, { ...comp, club_id: null }, 'u1');
    await syncClubCalendarEvent(client, { ...comp, event_date: null }, 'u1');
    expect(client.calls).toEqual([]);
  });

  it('crea el evento del club si no existe', async () => {
    const client = fakeClient([]);
    expect(await syncClubCalendarEvent(client, comp, 'u1')).toBeNull();
    expect(client.calls).toHaveLength(1);
    expect(client.calls[0].op).toBe('insert');
    expect(client.calls[0].row).toMatchObject({
      club_id: 'club1', competition_id: 'c1', event_category: 'competition', title: 'GP Invierno', event_date: '2027-01-15',
    });
  });

  it('actualiza el evento enlazado si ya existe', async () => {
    const client = fakeClient([{ id: 'e1' }]);
    await syncClubCalendarEvent(client, comp, 'u1');
    expect(client.calls).toEqual([
      { table: 'club_events', op: 'update', patch: { title: 'GP Invierno', event_date: '2027-01-15', start_time: '10:00:00', location: 'Pista' } },
    ]);
  });
});
