import React, { useCallback, useEffect, useState } from 'react';
import { Palette, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import api from '../lib/axios';
import { CatalogPhoto } from './admin/PhotoThumb';
import { Alert, AlertDescription } from './ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from './ui/alert-dialog';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { Progress } from './ui/progress';
import { Spinner } from './ui/spinner';

const API = '/admin/catalog-colors';
const POLL_MS = 3000;
const PAGE_SIZE = 24;

const fmt = (n) => Number(n || 0).toLocaleString('es-ES');
const errorText = (e, fallback) => e.response?.data?.error || e.message || fallback;

function ColorItem({ item, children }) {
  return (
    <li className="flex min-w-0 items-center gap-3 rounded-md border p-2">
      <CatalogPhoto item={item} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium" title={item.model_name}>{item.model_name}</p>
        <p className="truncate text-xs text-muted-foreground">{item.manufacturer} · {item.reference}</p>
        <div className="mt-1 flex flex-wrap items-center gap-1">{children}</div>
      </div>
    </li>
  );
}

const Grid = ({ children }) => <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{children}</ul>;

/** Rellena el color de las fichas con foto y sin color, analizando la foto. */
export default function AdminCatalogColors() {
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(null);
  const [previewing, setPreviewing] = useState(false);
  /** Lista abierta: { type: 'filled' | 'unclear', page, items, total } */
  const [results, setResults] = useState(null);
  const [undoing, setUndoing] = useState('');

  const loadStatus = useCallback(async () => {
    try {
      const { data } = await api.get(API);
      setStatus(data);
      setError('');
    } catch (e) {
      setError(errorText(e, 'Error al cargar los colores por foto'));
    }
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const run = status?.run;
  const running = Boolean(run?.running);
  useEffect(() => {
    if (!running) return undefined;
    const timer = setInterval(loadStatus, POLL_MS);
    return () => clearInterval(timer);
  }, [running, loadStatus]);

  const tryPhotos = async () => {
    setPreviewing(true);
    try {
      const { data } = await api.post(`${API}/preview`, null, { timeout: 120000 });
      setPreview(data.items);
      setResults(null);
    } catch (e) {
      toast.error(errorText(e, 'No se pudo hacer la prueba'));
    } finally {
      setPreviewing(false);
    }
  };

  const post = async (path, fallback) => {
    try {
      await api.post(`${API}/${path}`);
      await loadStatus();
    } catch (e) {
      toast.error(errorText(e, fallback));
    }
  };

  const startRun = () => {
    setPreview(null);
    return post('run', 'No se pudo empezar');
  };

  const openResults = async (type, page = 1) => {
    try {
      const { data } = await api.get(`${API}/results`, { params: { type, page } });
      setResults({ type, page, ...data });
      setPreview(null);
    } catch (e) {
      toast.error(errorText(e, 'No se pudo cargar la lista'));
    }
  };

  const undo = async (item) => {
    setUndoing(item.id);
    try {
      await api.post(`${API}/${item.id}/undo`);
      setResults((current) => current && {
        ...current,
        items: current.items.filter((row) => row.id !== item.id),
        total: current.total - 1,
      });
      await loadStatus();
    } catch (e) {
      toast.error(errorText(e, 'No se pudo quitar el color'));
    } finally {
      setUndoing('');
    }
  };

  const canAnalyse = Boolean(status?.configured && status.pending > 0 && !running);
  const pages = results ? Math.max(1, Math.ceil(results.total / PAGE_SIZE)) : 1;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <Palette className="size-5" aria-hidden />
          Color por foto
        </CardTitle>
        <CardDescription>
          Mira la foto de cada ficha sin color y le pone el predominante. No cambia los colores que ya están puestos.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error ? (
          <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>
        ) : null}
        {!status && !error ? <Spinner className="mx-auto" /> : null}

        {status ? (
          <>
            {!status.configured ? (
              <Alert>
                <AlertDescription>Falta la clave OPENAI_API_KEY en el servidor (Render).</AlertDescription>
              </Alert>
            ) : null}

            <p className="text-sm">
              {status.pending > 0
                ? `${fmt(status.pending)} fichas con foto y sin color por analizar.`
                : 'No quedan fichas con foto y sin color por analizar.'}
            </p>

            {running ? (
              <div className="space-y-2">
                <Progress value={run.total ? (run.done / run.total) * 100 : 0} aria-label="Fichas analizadas" />
                <p className="text-sm text-muted-foreground tabular-nums">
                  {fmt(run.done)} de {fmt(run.total)} · {fmt(run.filled)} con color · {fmt(run.unclear)} sin color claro
                  {run.errors ? ` · ${fmt(run.errors)} con error` : ''}
                </p>
              </div>
            ) : null}
            {!running && run?.error ? (
              <Alert variant="destructive">
                <AlertDescription>El análisis se ha parado: {run.error}</AlertDescription>
              </Alert>
            ) : null}

            <div className="flex flex-wrap gap-2">
              {running ? (
                <Button type="button" variant="outline" onClick={() => post('stop', 'No se pudo parar')}>
                  Parar
                </Button>
              ) : (
                <>
                  <Button type="button" variant="outline" onClick={tryPhotos} disabled={!canAnalyse || previewing}>
                    {previewing ? 'Analizando…' : 'Probar con 12 fotos'}
                  </Button>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button type="button" disabled={!canAnalyse || previewing}>Rellenar colores</Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>¿Rellenar el color de {fmt(status.pending)} fichas?</AlertDialogTitle>
                        <AlertDialogDescription>
                          Los colores se ven en el catálogo público en cuanto se guardan. Podrás quitarlos uno a uno.
                          A partir de ahora, las fichas nuevas con foto se analizarán solas cada día.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancelar</AlertDialogCancel>
                        <AlertDialogAction onClick={startRun}>Rellenar</AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </>
              )}
              {status.filled > 0 ? (
                <Button type="button" variant="ghost" onClick={() => openResults('filled')}>
                  Ver rellenados ({fmt(status.filled)})
                </Button>
              ) : null}
              {status.unclear > 0 ? (
                <Button type="button" variant="ghost" onClick={() => openResults('unclear')}>
                  Ver sin color claro ({fmt(status.unclear)})
                </Button>
              ) : null}
            </div>
          </>
        ) : null}

        {preview ? (
          <section className="space-y-2" aria-label="Prueba">
            <p className="text-sm text-muted-foreground">Prueba con fichas al azar. No se ha guardado nada.</p>
            <Grid>
              {preview.map((item) => (
                <ColorItem key={item.id} item={item}>
                  {item.color
                    ? <Badge variant="secondary">{item.color}</Badge>
                    : <span className="text-xs text-muted-foreground">{item.error || 'Sin color claro: se queda vacío'}</span>}
                </ColorItem>
              ))}
            </Grid>
          </section>
        ) : null}

        {results ? (
          <section className="space-y-2" aria-label="Fichas analizadas">
            <p className="text-sm text-muted-foreground">
              {results.type === 'filled'
                ? 'Colores puestos por la foto, los últimos primero.'
                : 'La foto no dejaba claro el color, o lo quitaste tú. Rellénalo a mano en Ítems.'}
            </p>
            <Grid>
              {results.items.map((item) => (
                <ColorItem key={item.id} item={item}>
                  {item.spec_color ? <Badge variant="secondary">{item.spec_color}</Badge> : null}
                  {item.color && item.spec_color === item.color ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2"
                      disabled={undoing === item.id}
                      aria-label={`Quitar el color de ${item.reference}`}
                      onClick={() => undo(item)}
                    >
                      <Undo2 className="mr-1 size-3.5" aria-hidden />
                      Quitar
                    </Button>
                  ) : null}
                </ColorItem>
              ))}
            </Grid>
            {pages > 1 ? (
              <div className="flex items-center gap-2">
                <Button type="button" variant="outline" size="sm" disabled={results.page <= 1} onClick={() => openResults(results.type, results.page - 1)}>
                  Anterior
                </Button>
                <span className="text-sm text-muted-foreground tabular-nums">{results.page} de {pages}</span>
                <Button type="button" variant="outline" size="sm" disabled={results.page >= pages} onClick={() => openResults(results.type, results.page + 1)}>
                  Siguiente
                </Button>
              </div>
            ) : null}
          </section>
        ) : null}
      </CardContent>
    </Card>
  );
}
