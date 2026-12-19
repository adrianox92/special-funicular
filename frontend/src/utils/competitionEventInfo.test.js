import { formatCompetitionEventDate, hasCompetitionEventInfo } from './competitionEventInfo';
import { formToPayload, emptyCompetitionForm, competitionToForm, suggestedRoundsPerDriver } from '../components/competition/settings/CompetitionFormFields';

describe('competitionEventInfo', () => {
  test('formatea fecha y hora sin desplazar el día', () => {
    const label = formatCompetitionEventDate({ event_date: '2027-01-15', start_time: '10:30:00' }, 'es');
    expect(label).toMatch(/15/);
    expect(label).toMatch(/10:30$/);
  });

  test('sin fecha devuelve null', () => {
    expect(formatCompetitionEventDate({ start_time: '10:00' }, 'es')).toBeNull();
    expect(hasCompetitionEventInfo({})).toBe(false);
    expect(hasCompetitionEventInfo({ location: 'Club' })).toBe(true);
  });

  test('crear no envía fecha/lugar vacíos; ajustes sí para poder borrarlos', () => {
    const form = { ...emptyCompetitionForm(), name: 'GP', num_slots: '8' };
    expect(formToPayload(form)).not.toHaveProperty('event_date');
    expect(formToPayload(form, { includeEmptyEvent: true })).toMatchObject({
      event_date: null,
      start_time: null,
      location: null,
    });
  });

  test('la hora solo se envía con fecha', () => {
    const form = { ...emptyCompetitionForm(), name: 'GP', num_slots: '8', start_time: '10:00' };
    expect(formToPayload(form)).not.toHaveProperty('start_time');
    const withDate = competitionToForm({ name: 'GP', num_slots: 8, event_date: '2027-01-15', start_time: '10:00:00', location: 'Pista' });
    expect(withDate.start_time).toBe('10:00');
    expect(formToPayload(withDate)).toMatchObject({ event_date: '2027-01-15', start_time: '10:00', location: 'Pista' });
  });

  test('carriles y formato: se omiten vacíos y la rotación solo va con simultáneo', () => {
    const base = { ...emptyCompetitionForm(), name: 'GP', num_slots: '8' };
    expect(formToPayload(base)).not.toHaveProperty('num_lanes');
    expect(formToPayload({ ...base, num_lanes: '4', heat_mode: 'RALLY', lane_rotation: true })).toMatchObject({
      num_lanes: 4,
      heat_mode: 'RALLY',
    });
    expect(formToPayload({ ...base, heat_mode: 'RALLY', lane_rotation: true })).not.toHaveProperty('lane_rotation');
    expect(formToPayload({ ...base, heat_mode: 'SIMULTANEOUS', lane_rotation: true }).lane_rotation).toBe(true);
  });

  test('rondas sugeridas por formato', () => {
    expect(suggestedRoundsPerDriver({ heat_mode: 'RALLY', num_lanes: '' }, 4)).toBe(4);
    expect(suggestedRoundsPerDriver({ heat_mode: 'SIMULTANEOUS', num_lanes: '6', lane_rotation: true })).toBe(6);
    expect(suggestedRoundsPerDriver({ heat_mode: 'SIMULTANEOUS', num_lanes: '6' })).toBe(1);
    expect(suggestedRoundsPerDriver({ heat_mode: '' })).toBeNull();
  });
});
