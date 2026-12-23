import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import api from '../lib/axios';

/**
 * Listado paginado en el servidor. Al cambiar los filtros vuelve a la página 1
 * y se descartan las respuestas que llegan tarde.
 *
 * @param {string} url
 * @param {Record<string, string|number>} filters los valores vacíos no se envían
 * @param {{ enabled?: boolean, errorMessage: string }} options
 */
export function useAdminPagedList(url, filters, { enabled = true, errorMessage }) {
  const filterKey = JSON.stringify(
    Object.entries(filters).filter(([, value]) => value !== '' && value != null),
  );
  const [position, setPosition] = useState({ filterKey, page: 1 });
  const [state, setState] = useState({ data: null, loading: enabled, error: null });
  const lastRequest = useRef(0);

  const page = position.filterKey === filterKey ? position.page : 1;
  const setPage = useCallback((next) => setPosition({ filterKey, page: next }), [filterKey]);

  const reload = useCallback(async () => {
    lastRequest.current += 1;
    const request = lastRequest.current;
    if (!enabled) {
      setState({ data: null, loading: false, error: null });
      return;
    }
    setState((prev) => ({ ...prev, loading: true, error: null }));
    try {
      const { data } = await api.get(url, {
        params: { ...Object.fromEntries(JSON.parse(filterKey)), page },
      });
      if (request !== lastRequest.current) return;
      setState({ data, loading: false, error: null });
      // El servidor puede devolver otra página si la pedida ya no existe.
      if (data.page && data.page !== page) setPage(data.page);
    } catch (err) {
      if (request !== lastRequest.current) return;
      const message = err.response?.data?.error || errorMessage;
      setState({ data: null, loading: false, error: message });
      toast.error(message);
    }
  }, [url, filterKey, page, enabled, errorMessage, setPage]);

  useEffect(() => {
    reload();
    return () => {
      lastRequest.current += 1;
    };
  }, [reload]);

  return { ...state, page, setPage, reload };
}
