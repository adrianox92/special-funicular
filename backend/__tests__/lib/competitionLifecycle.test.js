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
    expect(update).toHaveBeenCalledWith({ status: STATUS.RUNNING, external_status: 'RUNNING' });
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

describe('competitionLifecycle — un solo estado web/apps', () => {
  const {
    externalStatusFromStatus,
    statusFromExternalStatus,
    withExternalStatus,
  } = require('../../lib/competitionLifecycle');

  it('traduce el estado web al de las apps', () => {
    expect(externalStatusFromStatus('draft')).toBe('DRAFT');
    expect(externalStatusFromStatus('published')).toBe('DRAFT');
    expect(externalStatusFromStatus('running')).toBe('RUNNING');
    expect(externalStatusFromStatus('closed')).toBe('FINISHED');
  });

  it('lo que marca la app avanza el estado web, nunca lo retrocede', () => {
    expect(statusFromExternalStatus('published', 'RUNNING')).toBe('running');
    expect(statusFromExternalStatus('draft', 'RUNNING')).toBe('running');
    expect(statusFromExternalStatus('running', 'RUNNING')).toBeNull();
    expect(statusFromExternalStatus('running', 'FINISHED')).toBe('closed');
    expect(statusFromExternalStatus('published', 'FINISHED')).toBe('closed');
    expect(statusFromExternalStatus('closed', 'FINISHED')).toBeNull();
    expect(statusFromExternalStatus('running', 'DRAFT')).toBeNull();
    expect(statusFromExternalStatus('closed', 'RUNNING')).toBeNull();
  });

  it('rellena external_status solo si falta', () => {
    expect(withExternalStatus({ status: 'running' }).external_status).toBe('RUNNING');
    expect(withExternalStatus({ status: 'closed', external_status: 'RUNNING' }).external_status).toBe('RUNNING');
    expect(withExternalStatus(null)).toBeNull();
  });
});
