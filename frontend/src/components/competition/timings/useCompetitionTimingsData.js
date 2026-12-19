import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import axios from '../../../lib/axios';
import { useAuth } from '../../../context/AuthContext';
import { isLicenseAdminUser } from '../../../lib/licenseAdmin';
import { buildAggregatedTimes } from './timingUtils';

/**
 * Carga y deriva todos los datos de tiempos de una competición.
 */
export default function useCompetitionTimingsData(competitionId) {
  const { user } = useAuth();
  const { t } = useTranslation('competitions');

  const [competition, setCompetition] = useState(null);
  const [participants, setParticipants] = useState([]);
  const [timings, setTimings] = useState([]);
  const [progress, setProgress] = useState(null);
  const [circuits, setCircuits] = useState([]);
  const [pointsByParticipant, setPointsByParticipant] = useState({});
  const [categoryRankings, setCategoryRankings] = useState([]);
  const [hasCategoryRules, setHasCategoryRules] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const reload = useCallback(
    async ({ silent = false } = {}) => {
      if (!competitionId) return;
      try {
        if (!silent) setLoading(true);
        const compResponse = await axios.get(`/competitions/${competitionId}`);
        const organizerId = compResponse.data?.organizer;
        // Solo admin puede listar circuitos de otro usuario; el resto usa los propios/club.
        const canLoadOrganizerCircuits =
          Boolean(organizerId) && (organizerId === user?.id || isLicenseAdminUser(user));
        const [partResponse, timingsResponse, progressResponse, circuitsResponse] = await Promise.all([
          axios.get(`/competitions/${competitionId}/participants`),
          axios.get(`/competitions/${competitionId}/timings`),
          axios.get(`/competitions/${competitionId}/progress`),
          canLoadOrganizerCircuits
            ? axios.get('/circuits', { params: { owner_user_id: organizerId } })
            : axios.get('/circuits'),
        ]);
        setCompetition(compResponse.data);
        setParticipants(partResponse.data || []);
        setTimings(timingsResponse.data || []);
        setProgress(progressResponse.data);
        setCircuits(circuitsResponse.data || []);
        const points = {};
        (progressResponse.data?.participant_stats || []).forEach((p) => {
          points[p.participant_id] = p.points || 0;
        });
        setPointsByParticipant(points);
        setCategoryRankings(progressResponse.data?.category_rankings || []);
        setHasCategoryRules(Boolean(progressResponse.data?.has_category_rules));
        setError(null);
      } catch (err) {
        console.error('Error al cargar datos:', err);
        setError(err.response?.data?.error || t('timingsPage.loadError'));
      } finally {
        setLoading(false);
      }
    },
    [competitionId, user, t],
  );

  useEffect(() => {
    reload();
  }, [reload]);

  const canUseOrganizerTools = Boolean(
    (user?.id && competition?.organizer === user.id) || isLicenseAdminUser(user),
  );
  const isAdminDebug = Boolean(
    isLicenseAdminUser(user) && competition?.organizer && user?.id !== competition.organizer,
  );

  const participantsMap = useMemo(() => {
    const map = {};
    participants.forEach((p) => {
      map[p.id] = p;
    });
    return map;
  }, [participants]);

  const timingsByParticipant = useMemo(() => {
    const map = {};
    timings.forEach((tm) => {
      if (!map[tm.participant_id]) map[tm.participant_id] = [];
      map[tm.participant_id].push(tm);
    });
    return map;
  }, [timings]);

  const timingsByRound = useMemo(() => {
    const map = {};
    timings.forEach((tm) => {
      if (!map[tm.round_number]) map[tm.round_number] = [];
      map[tm.round_number].push(tm);
    });
    return map;
  }, [timings]);

  const aggregatedTimes = useMemo(
    () =>
      buildAggregatedTimes(timings, {
        rounds: competition?.rounds || 0,
        pointsByParticipant,
        hasCategoryRules,
      }),
    [timings, competition?.rounds, pointsByParticipant, hasCategoryRules],
  );

  const totalRequired = participants.length * (competition?.rounds || 0);
  const isComplete = Boolean(competition) && participants.length > 0 && timings.length >= totalRequired;
  const isClosed = competition?.status === 'closed';

  const getParticipantName = useCallback(
    (participantId) => participantsMap[participantId]?.driver_name || t('timingsPage.unknown'),
    [participantsMap, t],
  );

  const getVehicleInfo = useCallback(
    (participantId) => {
      const p = participantsMap[participantId];
      if (!p) return t('timingsPage.unknown');
      if (p.vehicles) return `${p.vehicles.manufacturer} ${p.vehicles.model}`;
      if (p.vehicle_model) return p.vehicle_model;
      return t('timingsPage.noVehicle');
    },
    [participantsMap, t],
  );

  /** Participantes sin tiempo en esa ronda. */
  const getAvailableParticipantsForRound = useCallback(
    (roundNumber) => {
      if (!roundNumber) return participants;
      const r = parseInt(roundNumber, 10);
      const withTime = new Set(timings.filter((tm) => tm.round_number === r).map((tm) => tm.participant_id));
      return participants.filter((p) => !withTime.has(p.id));
    },
    [participants, timings],
  );

  return {
    competition,
    participants,
    timings,
    progress,
    circuits,
    pointsByParticipant,
    categoryRankings,
    hasCategoryRules,
    loading,
    error,
    reload,
    canUseOrganizerTools,
    isAdminDebug,
    participantsMap,
    timingsByParticipant,
    timingsByRound,
    aggregatedTimes,
    totalRequired,
    isComplete,
    isClosed,
    getParticipantName,
    getVehicleInfo,
    getAvailableParticipantsForRound,
  };
}
