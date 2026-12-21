const { buildCompetitionSocialSummary, MAX_ROWS } = require('../../lib/competitionSocialSummary');

function participant(i, extra = {}) {
  return {
    position: i + 1,
    driver_name: `Piloto ${i + 1}`,
    vehicle_info: 'Scalextric Porsche 911',
    points: 0,
    total_time: `3:4${i}.000`,
    total_time_seconds: 220 + i,
    total_laps: 30,
    best_lap_time: `0:07.${500 + i}`,
    ...extra,
  };
}

describe('buildCompetitionSocialSummary', () => {
  const competition = { name: 'GP Navidad', circuit_name: 'Club', rounds: 4, created_at: '2026-12-01T10:00:00Z' };

  it('resume competición, vuelta rápida y diferencias con el líder', () => {
    const sorted = [participant(0), participant(1, { best_lap_time: '0:07.100' }), participant(2)];
    const out = buildCompetitionSocialSummary({
      competition,
      payload: { sortedParticipants: sorted, rules: [] },
      clubName: 'Club Slot',
      clubLogo: 'data:image/webp;base64,AQID',
      eventInfo: { event_date: '2026-12-14', location: 'Santander' },
    });
    expect(out.competition).toMatchObject({ name: 'GP Navidad', rounds: 4, event_date: '2026-12-14', location: 'Santander' });
    expect(out.club_name).toBe('Club Slot');
    expect(out.club_logo).toBe('data:image/webp;base64,AQID');
    expect(out.has_points).toBe(false);
    expect(out.participant_count).toBe(3);
    expect(out.fastest_lap).toMatchObject({ driver_name: 'Piloto 2', time: '0:07.100' });
    expect(out.participants[0].gap_seconds).toBeNull();
    expect(out.participants[2].gap_seconds).toBe(2);
  });

  it('detecta puntos por reglas o por puntos asignados', () => {
    const withRules = buildCompetitionSocialSummary({
      competition,
      payload: { sortedParticipants: [participant(0)], rules: [{ id: 1 }] },
    });
    expect(withRules.has_points).toBe(true);
    const withPts = buildCompetitionSocialSummary({
      competition,
      payload: { sortedParticipants: [participant(0, { points: 10 })], rules: [] },
    });
    expect(withPts.has_points).toBe(true);
  });

  it('ignora vueltas vacías (00:00.000) y coches sin datos, y limita filas', () => {
    const sorted = Array.from({ length: 20 }, (_, i) =>
      participant(i, { best_lap_time: '00:00.000', vehicle_info: 'null null' })
    );
    const out = buildCompetitionSocialSummary({ competition, payload: { sortedParticipants: sorted, rules: [] } });
    expect(out.fastest_lap).toBeNull();
    expect(out.participants).toHaveLength(MAX_ROWS);
    expect(out.participants[0].vehicle_info).toBeNull();
    expect(out.participants[0].best_lap_time).toBeNull();
    expect(out.participant_count).toBe(20);
  });
});
