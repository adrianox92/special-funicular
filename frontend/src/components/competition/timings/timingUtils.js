/**
 * Utilidades puras de tiempos de competición (formato mm:ss.mmm).
 * Mantener alineado con backend/routes/competitions.js.
 */

/** mm:ss.mmm → segundos (0 si el formato no es válido). */
export function timeStringToSeconds(str) {
  if (!str) return 0;
  const match = String(str).match(/^(\d{2}):(\d{2})\.(\d{3})$/);
  if (!match) return 0;
  const [, min, sec, ms] = match.map(Number);
  return min * 60 + sec + ms / 1000;
}

/** segundos → mm:ss.mmm */
export function secondsToTimeString(seconds) {
  if (typeof seconds !== 'number' || Number.isNaN(seconds)) return '00:00.000';
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = (seconds % 60).toFixed(3);
  return `${String(minutes).padStart(2, '0')}:${remainingSeconds.padStart(6, '0')}`;
}

/** Promedio por vuelta = tiempo total / vueltas (formato mm:ss.mmm). */
export function averageTimeFromTotalAndLaps(totalTimeStr, lapsStr) {
  if (!totalTimeStr || lapsStr === '' || lapsStr === undefined || lapsStr === null) {
    return '';
  }
  const totalSeconds = timeStringToSeconds(totalTimeStr);
  if (totalSeconds <= 0) return '';
  const laps = parseInt(lapsStr, 10);
  if (!Number.isFinite(laps) || laps <= 0) return '';
  const averageSeconds = totalSeconds / laps;
  const avgMinutes = Math.floor(averageSeconds / 60);
  const avgSeconds = Math.floor(averageSeconds % 60);
  const avgMilliseconds = Math.floor((averageSeconds % 1) * 1000);
  return `${String(avgMinutes).padStart(2, '0')}:${String(avgSeconds).padStart(2, '0')}.${String(avgMilliseconds).padStart(3, '0')}`;
}

/** Misma lógica que en backend: ignorar 00:00.000 e inválidos. */
export function lapTimeStringToSeconds(str) {
  if (!str || typeof str !== 'string') return null;
  const parts = str.split(':');
  if (parts.length < 2) return null;
  const min = parseFloat(parts[0]);
  const rest = parseFloat(parts[1]);
  if (Number.isNaN(min) || Number.isNaN(rest)) return null;
  return min * 60 + rest;
}

export function isUsableBestLapTimeString(str) {
  const s = lapTimeStringToSeconds(str);
  return s != null && s > 0;
}

/** Tiempo de carrera + penalización; usa total_time si falta total_time_timestamp. */
export function adjustedRaceTimeSeconds(timing) {
  if (timing.did_not_participate) return null;
  const base = Number(timing.total_time_timestamp) || timeStringToSeconds(timing.total_time);
  return base + (Number(timing.penalty_seconds) || 0);
}

export function mapParticipantStatToAggregatedRow(stat, totalRounds) {
  return {
    id: stat.participant_id,
    participant_id: stat.participant_id,
    total_time_seconds: stat.total_time_seconds || 0,
    penalty_seconds: stat.penalty_seconds || 0,
    best_lap_time: stat.best_lap_time,
    rounds_completed: stat.rounds_completed || 0,
    rounds_dnp: stat.rounds_dnp || 0,
    total_laps: stat.total_laps || 0,
    position: stat.position,
    total_time_formatted: stat.total_time,
    has_completed_all_rounds:
      (stat.rounds_completed || 0) - (stat.rounds_dnp || 0) >= (totalRounds || 0),
  };
}

/**
 * Clasificación agregada en cliente: puntos (si no hay reglas por categoría) → rondas corridas → tiempo.
 * Las rondas corridas van antes que el tiempo para que un NP o una ronda pendiente no mejoren la posición.
 */
export function buildAggregatedTimes(timings, { rounds = 0, pointsByParticipant = {}, hasCategoryRules = false } = {}) {
  const aggregatedData = {};
  timings.forEach((timing) => {
    const key = String(timing.participant_id);
    if (!aggregatedData[key]) {
      aggregatedData[key] = {
        id: key,
        participant_id: key,
        total_time_seconds: 0,
        penalty_seconds: 0,
        best_lap_time: null,
        rounds_completed: 0,
        rounds_dnp: 0,
        total_laps: 0,
      };
    }
    const row = aggregatedData[key];
    // Cada fila en BD cuenta como ronda registrada (incluye NP).
    row.rounds_completed += 1;
    if (timing.did_not_participate) {
      row.rounds_dnp += 1;
      return;
    }
    const penalty = Number(timing.penalty_seconds) || 0;
    row.total_time_seconds += timeStringToSeconds(timing.total_time) + penalty;
    row.penalty_seconds += penalty;
    if (isUsableBestLapTimeString(timing.best_lap_time)) {
      const curLap = lapTimeStringToSeconds(timing.best_lap_time);
      const bestSoFar = row.best_lap_time != null ? lapTimeStringToSeconds(row.best_lap_time) : null;
      if (bestSoFar == null || (curLap != null && curLap < bestSoFar)) {
        row.best_lap_time = timing.best_lap_time;
      }
    }
    row.total_laps += timing.laps;
  });
  return Object.values(aggregatedData)
    .sort((a, b) => {
      if (!hasCategoryRules) {
        const ptsA = pointsByParticipant[a.participant_id] ?? 0;
        const ptsB = pointsByParticipant[b.participant_id] ?? 0;
        if (ptsA !== ptsB) return ptsB - ptsA;
      }
      const racedA = a.rounds_completed - a.rounds_dnp;
      const racedB = b.rounds_completed - b.rounds_dnp;
      if (racedA !== racedB) return racedB - racedA;
      if (a.total_time_seconds && b.total_time_seconds) {
        return a.total_time_seconds - b.total_time_seconds;
      }
      if (a.total_time_seconds && !b.total_time_seconds) return -1;
      if (!a.total_time_seconds && b.total_time_seconds) return 1;
      return 0;
    })
    .map((data, index) => ({
      ...data,
      position: index + 1,
      total_time_formatted: secondsToTimeString(data.total_time_seconds),
      has_completed_all_rounds: data.rounds_completed - data.rounds_dnp >= rounds,
    }));
}

/** Tiempos de una ronda ordenados (NP al final) + mejor vuelta. */
export function sortRoundTimings(roundTimings) {
  const sorted = [...roundTimings].sort((a, b) => {
    if (a.did_not_participate && !b.did_not_participate) return 1;
    if (!a.did_not_participate && b.did_not_participate) return -1;
    if (a.did_not_participate && b.did_not_participate) return 0;
    return (adjustedRaceTimeSeconds(a) ?? 0) - (adjustedRaceTimeSeconds(b) ?? 0);
  });
  const participating = sorted.filter((t) => !t.did_not_participate);
  const withUsableLap = participating.filter((t) => isUsableBestLapTimeString(t.best_lap_time));
  const bestLap = withUsableLap.reduce((best, current) => {
    if (!best) return current;
    const cur = lapTimeStringToSeconds(current.best_lap_time);
    const bestS = lapTimeStringToSeconds(best.best_lap_time);
    if (cur == null || bestS == null) return best;
    return cur < bestS ? current : best;
  }, null);
  return { sorted, participating, bestLap };
}

/**
 * Siguiente hueco pendiente (ronda más baja con huecos, y dentro de ella el orden de salida).
 * @returns {{ participant_id: string, round_number: number } | null}
 */
export function findNextPendingSlot(participants, timings, rounds) {
  if (!participants?.length || !rounds) return null;
  const ordered = [...participants].sort((a, b) => {
    const ao = a.start_order ?? Number.MAX_SAFE_INTEGER;
    const bo = b.start_order ?? Number.MAX_SAFE_INTEGER;
    return ao - bo;
  });
  const done = new Set(timings.map((t) => `${t.round_number}:${t.participant_id}`));
  for (let r = 1; r <= rounds; r += 1) {
    for (const p of ordered) {
      if (!done.has(`${r}:${p.id}`)) return { participant_id: p.id, round_number: r };
    }
  }
  return null;
}

/** Descarga un blob con el nombre indicado. */
export function downloadBlob(data, filename) {
  const url = window.URL.createObjectURL(new Blob([data]));
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
}

export function exportFilename(competitionName, ext, suffix = '') {
  const safe = String(competitionName || 'competicion').replace(/[^a-zA-Z0-9]/g, '_');
  const date = new Date().toISOString().split('T')[0];
  return `competicion_${safe}${suffix ? `_${suffix}` : ''}_${date}.${ext}`;
}
