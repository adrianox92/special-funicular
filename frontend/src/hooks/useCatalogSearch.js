import { useCallback, useEffect, useRef, useState } from 'react';
import api from '../lib/axios';

const PAGE_SIZE = 30;
const EMPTY = { query: '', items: [], total: 0, page: 0, partial: false };

/** Búsqueda en el catálogo por páginas. Una búsqueda nueva cancela la anterior. */
export function useCatalogSearch() {
  const [result, setResult] = useState(EMPTY);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const controllerRef = useRef(null);

  useEffect(() => () => controllerRef.current?.abort(), []);

  const request = useCallback(async (query, page, setBusy, apply) => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoading(false);
    setLoadingMore(false);
    setFailed(false);
    setBusy(true);
    try {
      const { data } = await api.get('/catalog/search', {
        params: { q: query, page, limit: PAGE_SIZE },
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      const items = data?.items ?? [];
      apply({ query, page, items, total: data?.total ?? items.length, partial: Boolean(data?.partial) });
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }, []);

  const clear = useCallback(() => {
    controllerRef.current?.abort();
    setResult(EMPTY);
    setLoading(false);
    setLoadingMore(false);
    setFailed(false);
  }, []);

  const search = useCallback(
    async (q) => {
      const query = q.trim();
      if (!query) {
        clear();
        return;
      }
      setResult(EMPTY);
      await request(query, 1, setLoading, setResult);
    },
    [clear, request],
  );

  const loadMore = useCallback(
    () =>
      request(result.query, result.page + 1, setLoadingMore, (next) =>
        setResult((prev) => {
          const seen = new Set(prev.items.map((item) => item.id));
          return { ...next, items: [...prev.items, ...next.items.filter((item) => !seen.has(item.id))] };
        }),
      ),
    [request, result.query, result.page],
  );

  return { ...result, pageSize: PAGE_SIZE, loading, loadingMore, failed, search, loadMore, clear };
}
