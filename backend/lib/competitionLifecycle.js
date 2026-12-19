'use strict';

/** Estados internos de competición (columna `competitions.status`). */
const STATUS = {
  DRAFT: 'draft',
  PUBLISHED: 'published',
  RUNNING: 'running',
  CLOSED: 'closed',
};

/** Normaliza fila antigua sin columna o valor null. */
function normalizeStatus(competition) {
  const s = competition?.status;
  if (!s || typeof s !== 'string') return STATUS.PUBLISHED;
  return s;
}

function timingForbiddenReason(status) {
  const s = normalizeStatus({ status });
  if (s === STATUS.CLOSED) return 'La competición está cerrada; no se pueden registrar tiempos.';
  return null;
}

function participantMutationForbiddenReason(status) {
  const s = normalizeStatus({ status });
  if (s === STATUS.CLOSED || s === STATUS.RUNNING) {
    return 'No se pueden añadir ni eliminar participantes en este estado de la competición.';
  }
  return null;
}

function metadataEditForbiddenReason(status) {
  const s = normalizeStatus({ status });
  if (s === STATUS.CLOSED || s === STATUS.RUNNING) {
    return 'No se puede editar la configuración de la competición en este estado.';
  }
  return null;
}

/** Longitud mínima del motivo para desbloquear ajustes por fuerza mayor. */
const FORCE_UNLOCK_REASON_MIN = 10;
const FORCE_UNLOCK_REASON_MAX = 500;

/**
 * Decide si se puede editar la configuración y si hace falta registrar un desbloqueo.
 * Con la competición iniciada o cerrada solo se permite con un motivo (fuerza mayor).
 * @returns {{ error: string|null, forced: boolean, reason: string|null }}
 */
function resolveMetadataEdit(status, forceUnlockReason) {
  const block = metadataEditForbiddenReason(status);
  if (!block) return { error: null, forced: false, reason: null };
  const reason = typeof forceUnlockReason === 'string' ? forceUnlockReason.trim() : '';
  if (!reason) return { error: block, forced: false, reason: null };
  if (reason.length < FORCE_UNLOCK_REASON_MIN) {
    return {
      error: `Indica el motivo del desbloqueo (mínimo ${FORCE_UNLOCK_REASON_MIN} caracteres).`,
      forced: false,
      reason: null,
    };
  }
  return { error: null, forced: true, reason: reason.slice(0, FORCE_UNLOCK_REASON_MAX) };
}

function signupForbiddenReason(status) {
  const s = normalizeStatus({ status });
  if (s !== STATUS.PUBLISHED) {
    return 'Las inscripciones solo están abiertas cuando la competición está publicada.';
  }
  return null;
}

function registrationDeadlineExpired(competition) {
  const deadline = competition?.registration_deadline;
  if (!deadline) return false;
  return new Date() > new Date(deadline);
}

function registrationDeadlineForbiddenReason(competition) {
  if (registrationDeadlineExpired(competition)) {
    return 'El plazo de inscripción ha finalizado.';
  }
  return null;
}

/**
 * Transiciones manuales permitidas para PATCH status.
 * @returns {string|null} error message or null
 */
/**
 * Cuenta tiempos registrados en una competición.
 * @param {import('@supabase/supabase-js').SupabaseClient} supabase
 * @param {string} competitionId
 */
async function countCompetitionTimings(supabase, competitionId) {
  const { data: participants, error: partErr } = await supabase
    .from('competition_participants')
    .select('id')
    .eq('competition_id', competitionId);

  if (partErr) {
    throw new Error(partErr.message);
  }

  const participantIds = (participants || []).map((p) => p.id);
  if (participantIds.length === 0) {
    return 0;
  }

  const { count, error: countErr } = await supabase
    .from('competition_timings')
    .select('*', { count: 'exact', head: true })
    .in('participant_id', participantIds);

  if (countErr) {
    throw new Error(countErr.message);
  }

  return count || 0;
}

/**
 * Pasa la competición a `running` cuando se registra el primer tiempo y aún está publicada.
 * @param {import('@supabase/supabase-js').SupabaseClient} supabase
 * @param {string} competitionId
 * @param {string|null|undefined} currentStatus
 * @param {number} [timingsBefore]
 */
async function promoteCompetitionToRunningOnFirstTiming(
  supabase,
  competitionId,
  currentStatus,
  timingsBefore = 0,
) {
  if (normalizeStatus({ status: currentStatus }) !== STATUS.PUBLISHED) {
    return { promoted: false };
  }
  if (timingsBefore > 0) {
    return { promoted: false };
  }

  const { data, error } = await supabase
    .from('competitions')
    .update({ status: STATUS.RUNNING, external_status: 'RUNNING' })
    .eq('id', competitionId)
    .eq('status', STATUS.PUBLISHED)
    .select('id')
    .maybeSingle();

  if (error) {
    console.error('[competitionLifecycle] No se pudo pasar la competición a running:', error.message);
    return { promoted: false, error: error.message };
  }

  return { promoted: Boolean(data?.id) };
}

function validateManualStatusTransition(fromRaw, toRaw, opts = {}) {
  const from = normalizeStatus({ status: fromRaw });
  const to = normalizeStatus({ status: toRaw });
  const participantsCount = opts.participantsCount ?? 0;

  if (from === to) return null;

  if (from === STATUS.DRAFT && to === STATUS.PUBLISHED) return null;

  if (from === STATUS.PUBLISHED && to === STATUS.DRAFT) {
    if (participantsCount > 0) {
      return 'No se puede despublicar: ya hay participantes confirmados.';
    }
    return null;
  }

  if (from === STATUS.PUBLISHED && to === STATUS.RUNNING) {
    if (participantsCount < 1) {
      return 'No se puede empezar la carrera sin participantes.';
    }
    return null;
  }

  if (from === STATUS.RUNNING && to === STATUS.CLOSED) return null;

  if (from === STATUS.CLOSED && to === STATUS.PUBLISHED) return null;

  return `Transición no permitida: ${from} → ${to}`;
}

/**
 * Estado que ven las apps (Slot Lap Timer, DS-200 manager) a partir del estado web.
 * draft/published → DRAFT, running → RUNNING, closed → FINISHED.
 */
function externalStatusFromStatus(status) {
  const s = normalizeStatus({ status });
  if (s === STATUS.RUNNING) return 'RUNNING';
  if (s === STATUS.CLOSED) return 'FINISHED';
  return 'DRAFT';
}

/**
 * Estado web al que lleva un external_status enviado por una app, o null si no cambia.
 * Solo avanza: RUNNING pasa una publicada (o borrador) a en curso; FINISHED cierra.
 * DRAFT nunca retrocede una competición ya iniciada desde la web.
 */
function statusFromExternalStatus(currentStatus, externalStatus) {
  const cur = normalizeStatus({ status: currentStatus });
  const ext = String(externalStatus || '').toUpperCase();
  if (ext === 'RUNNING' && (cur === STATUS.DRAFT || cur === STATUS.PUBLISHED)) return STATUS.RUNNING;
  if (ext === 'FINISHED' && cur !== STATUS.CLOSED) return STATUS.CLOSED;
  return null;
}

/** Rellena external_status a partir de status cuando no lo ha fijado ninguna app. */
function withExternalStatus(competition) {
  if (!competition || typeof competition !== 'object') return competition;
  if (competition.external_status) return competition;
  return { ...competition, external_status: externalStatusFromStatus(competition.status) };
}

module.exports = {
  STATUS,
  externalStatusFromStatus,
  statusFromExternalStatus,
  withExternalStatus,
  normalizeStatus,
  timingForbiddenReason,
  participantMutationForbiddenReason,
  metadataEditForbiddenReason,
  resolveMetadataEdit,
  FORCE_UNLOCK_REASON_MIN,
  signupForbiddenReason,
  registrationDeadlineExpired,
  registrationDeadlineForbiddenReason,
  countCompetitionTimings,
  promoteCompetitionToRunningOnFirstTiming,
  validateManualStatusTransition,
};
