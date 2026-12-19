'use strict';

const {
  STATUS,
  promoteCompetitionToRunningOnFirstTiming,
} = require('../../lib/competitionLifecycle');

describe('competitionLifecycle — auto running', () => {
  it('no promueve si ya había tiempos', async () => {
    const supabase = { from: jest.fn() };
    const result = await promoteCompetitionToRunningOnFirstTiming(
      supabase,
      'comp-1',
      STATUS.PUBLISHED,
      3,
    );
    expect(result.promoted).toBe(false);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('no promueve si la competición no está publicada', async () => {
    const supabase = { from: jest.fn() };
    const result = await promoteCompetitionToRunningOnFirstTiming(
      supabase,
      'comp-1',
      STATUS.CLOSED,
      0,
    );
    expect(result.promoted).toBe(false);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('promueve published → running en el primer tiempo', async () => {
    const maybeSingle = jest.fn().mockResolvedValue({ data: { id: 'comp-1' }, error: null });
    const select = jest.fn().mockReturnValue({ maybeSingle });
    const eqStatus = jest.fn().mockReturnValue({ select });
    const eqId = jest.fn().mockReturnValue({ eq: eqStatus });
    const update = jest.fn().mockReturnValue({ eq: eqId });
    const from = jest.fn().mockReturnValue({ update });
    const supabase = { from };

    const result = await promoteCompetitionToRunningOnFirstTiming(
      supabase,
      'comp-1',
      STATUS.PUBLISHED,
      0,
    );

    expect(result.promoted).toBe(true);
    expect(from).toHaveBeenCalledWith('competitions');
    expect(update).toHaveBeenCalledWith({ status: STATUS.RUNNING });
    expect(eqId).toHaveBeenCalledWith('id', 'comp-1');
    expect(eqStatus).toHaveBeenCalledWith('status', STATUS.PUBLISHED);
  });
});

describe('competitionLifecycle — transiciones y desbloqueo', () => {
  const {
    validateManualStatusTransition,
    resolveMetadataEdit,
  } = require('../../lib/competitionLifecycle');

  it('permite empezar la carrera (published → running) con participantes', () => {
    expect(validateManualStatusTransition('published', 'running', { participantsCount: 3 })).toBeNull();
  });

  it('no permite empezar la carrera sin participantes', () => {
    expect(validateManualStatusTransition('published', 'running', { participantsCount: 0 })).toMatch(/sin participantes/);
  });

  it('sigue sin permitir draft → running', () => {
    expect(validateManualStatusTransition('draft', 'running', { participantsCount: 3 })).toMatch(/no permitida/);
  });

  it('ajustes editables en borrador y publicada sin motivo', () => {
    expect(resolveMetadataEdit('draft')).toEqual({ error: null, forced: false, reason: null });
    expect(resolveMetadataEdit('published')).toEqual({ error: null, forced: false, reason: null });
  });

  it('ajustes bloqueados en running/closed sin motivo', () => {
    expect(resolveMetadataEdit('running').error).toBeTruthy();
    expect(resolveMetadataEdit('closed', '   ').error).toBeTruthy();
  });

  it('exige un motivo de al menos 10 caracteres para desbloquear', () => {
    expect(resolveMetadataEdit('running', 'corto').error).toMatch(/mínimo 10/);
    const ok = resolveMetadataEdit('running', '  Carril 3 averiado en la ronda 2  ');
    expect(ok).toEqual({ error: null, forced: true, reason: 'Carril 3 averiado en la ronda 2' });
  });
});
