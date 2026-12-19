import {
  timeStringToSeconds,
  secondsToTimeString,
  averageTimeFromTotalAndLaps,
  isUsableBestLapTimeString,
  buildAggregatedTimes,
  sortRoundTimings,
  findNextPendingSlot,
} from './timingUtils';

describe('timingUtils', () => {
  test('convierte mm:ss.mmm a segundos y vuelta', () => {
    expect(timeStringToSeconds('01:02.500')).toBeCloseTo(62.5);
    expect(timeStringToSeconds('bad')).toBe(0);
    expect(secondsToTimeString(62.5)).toBe('01:02.500');
  });

  test('promedio por vuelta', () => {
    expect(averageTimeFromTotalAndLaps('01:00.000', '10')).toBe('00:06.000');
    expect(averageTimeFromTotalAndLaps('01:00.000', '')).toBe('');
    expect(averageTimeFromTotalAndLaps('00:00.000', '5')).toBe('');
  });

  test('ignora mejores vueltas a cero', () => {
    expect(isUsableBestLapTimeString('00:00.000')).toBe(false);
    expect(isUsableBestLapTimeString('00:05.123')).toBe(true);
  });

  test('clasificación agregada suma penalizaciones y cuenta NP', () => {
    const timings = [
      { participant_id: 'a', total_time: '01:00.000', best_lap_time: '00:05.000', laps: 10, penalty_seconds: 2 },
      { participant_id: 'b', total_time: '01:01.000', best_lap_time: '00:04.900', laps: 10 },
      { participant_id: 'a', did_not_participate: true },
    ];
    const rows = buildAggregatedTimes(timings, { rounds: 1, hasCategoryRules: true });
    expect(rows.map((r) => r.participant_id)).toEqual(['b', 'a']);
    const a = rows.find((r) => r.participant_id === 'a');
    expect(a.total_time_seconds).toBeCloseTo(62);
    expect(a.rounds_dnp).toBe(1);
    expect(a.rounds_completed).toBe(2);
  });

  test('quien ha corrido más rondas va delante aunque sume más tiempo', () => {
    const timings = [
      { participant_id: 'corto', round_number: 1, total_time: '01:00.000', laps: 10 },
      { participant_id: 'largo', round_number: 1, total_time: '01:05.000', laps: 10 },
      { participant_id: 'largo', round_number: 2, total_time: '01:05.000', laps: 10 },
      { participant_id: 'np', round_number: 1, total_time: '00:58.000', laps: 10 },
      { participant_id: 'np', round_number: 2, did_not_participate: true },
    ];
    const rows = buildAggregatedTimes(timings, { rounds: 2, hasCategoryRules: true });
    expect(rows.map((r) => r.participant_id)).toEqual(['largo', 'np', 'corto']);
  });

  test('ordena una ronda dejando NP al final', () => {
    const { sorted, bestLap } = sortRoundTimings([
      { id: 1, did_not_participate: true },
      { id: 2, total_time: '01:05.000', best_lap_time: '00:05.000' },
      { id: 3, total_time: '01:00.000', best_lap_time: '00:05.500', penalty_seconds: 10 },
    ]);
    expect(sorted.map((t) => t.id)).toEqual([2, 3, 1]);
    expect(bestLap.id).toBe(2);
  });

  test('siguiente piloto pendiente respeta ronda y orden de salida', () => {
    const participants = [
      { id: 'x', start_order: 2 },
      { id: 'y', start_order: 1 },
    ];
    expect(findNextPendingSlot(participants, [], 2)).toEqual({ participant_id: 'y', round_number: 1 });
    expect(
      findNextPendingSlot(participants, [{ participant_id: 'y', round_number: 1 }, { participant_id: 'x', round_number: 1 }], 2),
    ).toEqual({ participant_id: 'y', round_number: 2 });
    expect(findNextPendingSlot(participants, [], 0)).toBeNull();
  });
});
