'use strict';

const { lapTimeStringToSeconds, isUsableBestLapTimeString } = require('./pointsCalculator');

/** Máximo de pilotos que se envían: la imagen más alta (historia) muestra el podio + 9 filas. */
const MAX_ROWS = 12;

function vehicleLabel(value) {
  const s = value == null ? '' : String(value).trim();
  if (!s || s === 'null null' || s === 'undefined undefined') return null;
  return s;
}

/**
 * Datos mínimos para dibujar la imagen «Para redes» en el navegador (historia 9:16 y publicación 4:5).
 *
 * @param {object} params
 * @param {object} params.competition — fila de competitions
 * @param {object} params.payload — de buildExportPayload
 * @param {string|null} [params.clubName]
 * @param {string|null} [params.clubLogo] — logo del club como data URL (o null)
 * @param {{ event_date?: string|null, start_time?: string|null, location?: string|null }} [params.eventInfo]
 */
function buildCompetitionSocialSummary({ competition, payload, clubName = null, clubLogo = null, eventInfo = {} }) {
  const sorted = payload.sortedParticipants || [];
  const rules = payload.rules || [];
  const hasPoints = rules.length > 0 || sorted.some((p) => (Number(p.points) || 0) > 0);
  const leaderSeconds = Number(sorted[0]?.total_time_seconds) || null;

  let fastestLap = null;
  sorted.forEach((p) => {
    if (!isUsableBestLapTimeString(p.best_lap_time)) return;
    const secs = lapTimeStringToSeconds(p.best_lap_time);
    if (!fastestLap || secs < fastestLap.seconds) {
      fastestLap = {
        driver_name: p.driver_name || '-',
        vehicle_info: vehicleLabel(p.vehicle_info),
        time: p.best_lap_time,
        seconds: secs,
      };
    }
  });

  const participants = sorted.slice(0, MAX_ROWS).map((p, idx) => {
    const totalSeconds = Number(p.total_time_seconds);
    const gap =
      idx > 0 && leaderSeconds && Number.isFinite(totalSeconds) && totalSeconds > 0
        ? totalSeconds - leaderSeconds
        : null;
    return {
      position: p.position ?? idx + 1,
      driver_name: p.driver_name || '-',
      team_name: p.team_name || null,
      vehicle_info: vehicleLabel(p.vehicle_info),
      points: Number(p.points) || 0,
      total_time: p.total_time || null,
      total_laps: Number(p.total_laps) || 0,
      best_lap_time: isUsableBestLapTimeString(p.best_lap_time) ? p.best_lap_time : null,
      gap_seconds: gap != null && gap >= 0 ? Number(gap.toFixed(3)) : null,
    };
  });

  return {
    competition: {
      name: competition.name || 'Competición',
      circuit_name: competition.circuit_name || null,
      rounds: Number(competition.rounds) || null,
      event_date: eventInfo.event_date || null,
      location: eventInfo.location || null,
      created_at: competition.created_at || null,
    },
    club_name: clubName,
    club_logo: clubLogo || null,
    has_points: hasPoints,
    participant_count: sorted.length,
    fastest_lap: fastestLap,
    participants,
  };
}

module.exports = { buildCompetitionSocialSummary, MAX_ROWS };
