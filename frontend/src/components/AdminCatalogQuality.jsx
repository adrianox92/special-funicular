import React, { useCallback, useEffect, useState } from 'react';
import { Check, Merge, Pencil, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import api from '../lib/axios';
import { CatalogPhoto } from './admin/PhotoThumb';
import ListPager from './admin/ListPager';
import MergeDuplicateDialog from './MergeDuplicateDialog';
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
import { Button } from './ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { Progress } from './ui/progress';
import { Spinner } from './ui/spinner';
import { Tabs, TabsList, TabsTrigger } from './ui/tabs';

const API = '/admin/catalog-quality';
const POLL_MS = 3000;
const PAGE_SIZE = 24;
/** Estimación por foto con gpt-6-luna. */
const USD_PER_PHOTO = 0.0005;

const KINDS = [
  { value: 'photo', label: 'Fotos', empty: 'No hay avisos de fotos.' },
  { value: 'duplicate', label: 'Repetidas', empty: 'No hay fichas repetidas.' },
  { value: 'data', label: 'Datos', empty: 'No hay datos imposibles.' },
];

const fmt = (n) => Number(n || 0).toLocaleString('es-ES');
const errorText = (e, fallback) => e.response?.data?.error || e.message || fallback;
const cost = (photos) => Math.max(0.1, photos * USD_PER_PHOTO)
  .toLocaleString('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function CatalogItem({ item, onEdit, children }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <CatalogPhoto item={item} />
      <div className="min-w-0 flex-1">
        <p className="break-words text-sm font-medium">{item.model_name}</p>
        <p className="text-xs text-muted-foreground">
          {item.manufacturer} · {item.reference}{item.dorsal ? ` · Dorsal ${item.dorsal}` : ''}
        </p>
        {children}
      </div>
      {onEdit ? (
        <Button type="button" variant="outline" size="sm" aria-label={`Editar ${item.reference}`} onClick={onEdit}>
          <Pencil className="size-3.5" aria-hidden />
          Editar
        </Button>
      ) : null}
    </div>
  );
}

/**
 * Avisos de fichas que parecen estar mal. No cambia nada por su cuenta.
 * @param {(item: object, issueId: string) => void} onEdit abre la ficha en el formulario
 * @param {() => void} [onMerged] se han unido dos fichas repetidas
 * @param {number} refreshKey cambia cuando se ha guardado una ficha desde ese formulario
 */
export default function AdminCatalogQuality({ onEdit, onMerged, refreshKey = 0 }) {
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');
  const [kind, setKind] = useState('photo');
  const [page, setPage] = useState(1);
  const [list, setList] = useState(null);
  const [preview, setPreview] = useState(null);
  const [previewing, setPreviewing] = useState(false);
  const [dismissing, setDismissing] = useState('');
  const [merging, setMerging] = useState(null);

  const loadStatus = useCallback(async () => {
    try {
      const { data } = await api.get(API);
      setStatus(data);
      setError('');
    } catch (e) {
      setError(errorText(e, 'Error al cargar la revisión'));
    }
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus, refreshKey]);

  const run = status?.run;
  const running = Boolean(run?.running);
  useEffect(() => {
    if (!running) return undefined;
    const timer = setInterval(loadStatus, POLL_MS);
    return () => clearInterval(timer);
  }, [running, loadStatus]);

  const loadList = useCallback(async () => {
    try {
      const { data } = await api.get(`${API}/issues`, { params: { kind, page } });
      if (!data.total || data.issues.length || page === 1) setList({ kind, ...data });
      else setPage(Math.ceil(data.total / PAGE_SIZE));
    } catch (e) {
      setList({ kind, issues: [], total: 0 });
      toast.error(errorText(e, 'No se pudieron cargar los avisos'));
    }
  }, [kind, page]);

  // Al acabar la revisión de fotos hay avisos nuevos.
  useEffect(() => {
    loadList();
  }, [loadList, refreshKey, running]);

  const tryPhotos = async () => {
    setPreviewing(true);
    try {
      const { data } = await api.post(`${API}/photos/preview`, null, { timeout: 120000 });
      setPreview(data.items);
    } catch (e) {
      toast.error(errorText(e, 'No se pudo hacer la prueba'));
    } finally {
      setPreviewing(false);
    }
  };

  const post = async (path, fallback) => {
    try {
      await api.post(`${API}/photos/${path}`);
      await loadStatus();
    } catch (e) {
      toast.error(errorText(e, fallback));
    }
  };

  const dismiss = async (issue) => {
    setDismissing(issue.id);
    try {
      await api.post(`${API}/issues/${issue.id}/dismiss`);
      await Promise.all([loadList(), loadStatus()]);
    } catch (e) {
      toast.error(errorText(e, 'No se pudo quitar el aviso'));
    } finally {
      setDismissing('');
    }
  };

  const canCheck = Boolean(status?.configured && status.pending > 0 && !running && !previewing);
  const current = list?.kind === kind ? list : null;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <ShieldCheck className="size-5" aria-hidden />
            Revisión de fotos
          </CardTitle>
          <CardDescription>
            Mira si la foto de cada ficha es la del coche que dice. Solo avisa: no cambia ninguna ficha.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {error ? <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert> : null}
          {!status && !error ? <Spinner className="mx-auto" /> : null}
          {status ? (
            <>
              {!status.configured ? (
                <Alert><AlertDescription>Falta la clave OPENAI_API_KEY en el servidor (Render).</AlertDescription></Alert>
              ) : null}
              <p className="text-sm tabular-nums">
                {status.pending > 0
                  ? `${fmt(status.pending)} fotos por revisar · ${fmt(status.checked)} revisadas`
                  : `No quedan fotos por revisar · ${fmt(status.checked)} revisadas`}
              </p>
              {running ? (
                <div className="space-y-2">
                  <Progress value={run.total ? (run.done / run.total) * 100 : 0} aria-label="Fotos revisadas" />
                  <p className="text-sm text-muted-foreground tabular-nums">
                    {fmt(run.done)} de {fmt(run.total)} · {fmt(run.flagged)} con aviso
                    {run.errors ? ` · ${fmt(run.errors)} con error` : ''}
                  </p>
                </div>
              ) : null}
              {!running && run?.error ? (
                <Alert variant="destructive">
                  <AlertDescription>La revisión se ha parado: {run.error}</AlertDescription>
                </Alert>
              ) : null}
              <div className="flex flex-wrap gap-2">
                {running ? (
                  <Button type="button" variant="outline" onClick={() => post('stop', 'No se pudo parar')}>Parar</Button>
                ) : (
                  <>
                    <Button type="button" variant="outline" onClick={tryPhotos} disabled={!canCheck}>
                      {previewing ? 'Revisando…' : 'Probar con 12 fotos'}
                    </Button>
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button type="button" disabled={!canCheck}>Revisar fotos</Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>¿Revisar {fmt(status.pending)} fotos?</AlertDialogTitle>
                          <AlertDialogDescription>
                            Costará unos {cost(status.pending)} $ en OpenAI. A partir de ahora, las fichas nuevas o
                            cambiadas se revisarán solas cada día.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancelar</AlertDialogCancel>
                          <AlertDialogAction onClick={() => { setPreview(null); post('run', 'No se pudo empezar'); }}>
                            Revisar
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </>
                )}
              </div>
            </>
          ) : null}
          {preview ? (
            <section className="space-y-2" aria-label="Prueba">
              <p className="text-sm text-muted-foreground">Prueba con fichas al azar. No se ha guardado nada.</p>
              <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {preview.map((item) => (
                  <li key={item.id} className="rounded-md border p-2">
                    <CatalogItem item={item}>
                      <p className={`mt-1 text-xs ${item.detail || item.error ? '' : 'text-muted-foreground'}`}>
                        {item.error || item.detail || 'Sin avisos'}
                      </p>
                    </CatalogItem>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Avisos</CardTitle>
          <CardDescription>Las fichas repetidas y los datos imposibles se buscan solos cada día.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Tabs value={kind} onValueChange={(value) => { setKind(value); setPage(1); }}>
            <TabsList>
              {KINDS.map(({ value, label }) => (
                <TabsTrigger key={value} value={value}>
                  {label}{status ? ` (${fmt(status.issues[value])})` : ''}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          {!current ? <Spinner className="mx-auto" /> : null}
          {current && !current.issues.length ? (
            <p className="text-sm text-muted-foreground">{KINDS.find((k) => k.value === kind).empty}</p>
          ) : null}
          {current?.issues.length ? (
            <>
              <ul className="grid gap-2 lg:grid-cols-2">
                {current.issues.map((issue) => (
                  <li key={issue.id} className="space-y-3 rounded-md border p-3">
                    <p className="text-sm">{issue.detail}</p>
                    <CatalogItem item={issue.item} onEdit={() => onEdit(issue.item, issue.id)} />
                    {issue.other ? (
                      <CatalogItem item={issue.other} onEdit={() => onEdit(issue.other, issue.id)} />
                    ) : null}
                    <div className="flex flex-wrap gap-2">
                      {kind === 'duplicate' && issue.other ? (
                        <Button
                          type="button"
                          size="sm"
                          aria-label={`Unificar ${issue.item.reference} y ${issue.other.reference}`}
                          onClick={() => setMerging(issue)}
                        >
                          <Merge className="size-3.5" aria-hidden />
                          Unificar
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={dismissing === issue.id}
                        aria-label={`Está bien: quitar el aviso de ${issue.item.reference}`}
                        onClick={() => dismiss(issue)}
                      >
                        <Check className="size-3.5" aria-hidden />
                        Está bien
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
              <ListPager page={page} total={current.total} pageSize={PAGE_SIZE} onChange={setPage} />
            </>
          ) : null}
        </CardContent>
      </Card>
      {merging ? (
        <MergeDuplicateDialog
          issue={merging}
          onClose={() => setMerging(null)}
          onMerged={() => { setMerging(null); loadList(); loadStatus(); onMerged?.(); }}
        />
      ) : null}
    </div>
  );
}
