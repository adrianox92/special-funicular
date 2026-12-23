import { useEffect, useState } from 'react';
import api from '../lib/axios';

const DEBOUNCE_MS = 300;
const MIN_QUERY_LENGTH = 2;

/**
 * Recambios del catálogo que encajan con el texto.
 * status: idle (texto corto) | loading | ready | error. Mientras carga se conservan los anteriores.
 */
export function useSparePartSuggestions(query) {
  const [parts, setParts] = useState([]);
  const [status, setStatus] = useState('idle');
  const q = query.trim();

  useEffect(() => {
    if (q.length < MIN_QUERY_LENGTH) {
      setParts([]);
      setStatus('idle');
      return undefined;
    }

    setStatus('loading');
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const { data } = await api.get('/inventory/catalog-suggest', {
          params: { q },
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setParts(Array.isArray(data?.parts) ? data.parts : []);
        setStatus('ready');
      } catch {
        if (controller.signal.aborted) return;
        setParts([]);
        setStatus('error');
      }
    }, DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [q]);

  return { parts, status };
}
