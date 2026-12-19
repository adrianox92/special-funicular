import { useEffect, useMemo, useState } from 'react';
import axios from '../../../lib/axios';
import { buildCompetitionCircuitOptions } from '../../../utils/competitionCircuits';

/** Circuitos personales + del club (si hay club) para elegir en una competición. */
export default function useCircuitOptions(clubId) {
  const [circuits, setCircuits] = useState([]);
  const [clubCircuits, setClubCircuits] = useState([]);

  useEffect(() => {
    let cancelled = false;
    axios
      .get('/circuits')
      .then((res) => !cancelled && setCircuits(Array.isArray(res.data) ? res.data : []))
      .catch((err) => console.error('Error al cargar circuitos:', err));
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (!clubId) {
      setClubCircuits([]);
      return undefined;
    }
    axios
      .get(`/clubs/${clubId}/circuits`)
      .then((res) => !cancelled && setClubCircuits(Array.isArray(res.data) ? res.data : []))
      .catch((err) => {
        console.error('Error al cargar circuitos del club:', err);
        if (!cancelled) setClubCircuits([]);
      });
    return () => {
      cancelled = true;
    };
  }, [clubId]);

  return useMemo(
    () => buildCompetitionCircuitOptions(circuits, clubCircuits, clubId || null),
    [circuits, clubCircuits, clubId],
  );
}
