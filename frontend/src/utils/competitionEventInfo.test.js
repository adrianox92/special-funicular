import { formatCompetitionEventDate, hasCompetitionEventInfo } from './competitionEventInfo';
import { formToPayload, emptyCompetitionForm, competitionToForm } from '../components/competition/settings/CompetitionFormFields';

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
});
