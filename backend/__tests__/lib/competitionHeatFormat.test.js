'use strict';

const { parseHeatFormat, suggestedRoundsPerDriver } = require('../../lib/competitionHeatFormat');

describe('competitionHeatFormat', () => {
  it('sin campos no toca nada', () => {
    expect(parseHeatFormat({ name: 'x' })).toEqual({ fields: {} });
  });

  it('normaliza carriles, modo y rotación', () => {
    expect(parseHeatFormat({ num_lanes: '4', heat_mode: 'simultaneous', lane_rotation: true }).fields).toEqual({
      num_lanes: 4,
      heat_mode: 'SIMULTANEOUS',
      lane_rotation: true,
    });
  });

  it('valida rangos y valores', () => {
    expect(parseHeatFormat({ num_lanes: 0 }).error).toMatch(/carriles/);
    expect(parseHeatFormat({ num_lanes: 17 }).error).toMatch(/carriles/);
    expect(parseHeatFormat({ num_lanes: 2.5 }).error).toMatch(/carriles/);
    expect(parseHeatFormat({ heat_mode: 'KO' }).error).toMatch(/Formato/);
  });

  it('la rotación se anula fuera del modo simultáneo', () => {
    expect(parseHeatFormat({ heat_mode: 'RALLY', lane_rotation: true }).fields.lane_rotation).toBeNull();
    expect(parseHeatFormat({ lane_rotation: true }, { heat_mode: 'RALLY' }).fields.lane_rotation).toBeNull();
    expect(parseHeatFormat({ lane_rotation: true }, { heat_mode: 'SIMULTANEOUS' }).fields.lane_rotation).toBe(true);
  });

  it('vacíos pasan a null', () => {
    expect(parseHeatFormat({ num_lanes: '', heat_mode: '' }).fields).toEqual({
      num_lanes: null,
      heat_mode: null,
      lane_rotation: null,
    });
  });

  it('rondas sugeridas por piloto', () => {
    expect(suggestedRoundsPerDriver({ heat_mode: 'RALLY', num_lanes: 4 })).toBe(4);
    expect(suggestedRoundsPerDriver({ heat_mode: 'SIMULTANEOUS', num_lanes: 4, lane_rotation: true })).toBe(4);
    expect(suggestedRoundsPerDriver({ heat_mode: 'SIMULTANEOUS', num_lanes: 4 })).toBe(1);
    expect(suggestedRoundsPerDriver({ heat_mode: 'RALLY' }, 6)).toBe(6);
    expect(suggestedRoundsPerDriver({})).toBeNull();
  });
});
