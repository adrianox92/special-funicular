import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, Link2, Plus, RefreshCw, Search } from 'lucide-react';
import { toast } from 'sonner';
import api from '../../lib/axios';
import { cn } from '../../lib/utils';
import { Alert, AlertDescription } from '../ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Skeleton } from '../ui/skeleton';
import { Switch } from '../ui/switch';
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs';
import CatalogCreateItemDialog from './CatalogCreateItemDialog';
import { CatalogPhoto, GaragePhotos } from './PhotoThumb';
import VehiclePicker from './VehiclePicker';

const PAGE_SIZE = 25;
const SEARCH_MAX = 100;
const SEARCH_DELAY_MS = 300;
/** Fotos del visor de una fila; al elegir coches cada uno enseña las suyas. */
const MAX_ROW_PHOTOS = 24;

const REFERENCE_REASONS = ['ref_exact', 'ref_alias', 'ref_prefix', 'ref_in_name', 'ean'];

const TABS = [
  { value: 'all', label: 'Todas' },
  { value: 'high', label: 'Seguras' },
  { value: 'review', label: 'Por revisar' },
  { value: 'none', label: 'Sin propuesta' },
  { value: 'missing', label: 'Faltan en el catálogo' },
];

const REASON_LABEL = {
  ref_exact: 'Misma referencia',
  ref_alias: 'Referencia alternativa',
  ean: 'Código de barras',
  ref_prefix: 'Misma referencia sin el prefijo de marca',
  ref_suffix: 'Referencia parcial',
  ref_variant: 'Variante de la referencia',
  ref_in_name: 'Referencia escrita en el modelo',
  brand_same: 'Misma marca',
  brand_similar: 'Marca parecida',
  name_same: 'Mismo nombre',
  name_similar: 'Nombre parecido',
  dorsal_same: 'Mismo dorsal',
};

const WARNING_LABEL = {
  ref_mismatch: 'La referencia no coincide',
  brand_different: 'Otra marca',
  name_conflict: 'El nombre no coincide',
  dorsal_different: 'Otro dorsal',
};

const EMPTY_TEXT = {
  high: 'No hay propuestas seguras pendientes.',
  review: 'No hay propuestas por revisar.',
  none: 'Todos los grupos tienen alguna propuesta.',
  missing: 'No falta ninguna referencia reconocible.',
};

/** Deep-link: ?ref= (alias ?q=) y ?manufacturer= (alias ?mfg=) se juntan en el buscador. */
function readSearchFromUrl() {
  const sp = new URLSearchParams(window.location.search);
  return [sp.get('manufacturer') || sp.get('mfg'), sp.get('ref') || sp.get('q')]
    .filter(Boolean)
    .join(' ')
    .trim()
    .slice(0, SEARCH_MAX);
}

function writeSearchToUrl(q) {
  const sp = new URLSearchParams(window.location.search);
  ['ref', 'manufacturer', 'mfg', 'q'].forEach((key) => sp.delete(key));
  if (q) sp.set('q', q);
  const qs = sp.toString();
  window.history.replaceState(null, '', `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`);
}

function plural(count, one, many) {
  return `${count} ${count === 1 ? one : many}`;
}

function errorText(err, fallback) {
  return err.response?.data?.error || err.message || fallback;
}

function groupName(group) {
  return [group.manufacturer, group.model].filter(Boolean).join(' · ') || 'Sin marca ni modelo';
}

/** Sin mirar las fotos solo se enlaza un coche suelto cuya referencia es la de la ficha. */
function canLinkUnseen(group) {
  return (
    group.confidence === 'high' &&
    group.vehicle_count === 1 &&
    (group.candidates[0]?.reasons || []).some((r) => REFERENCE_REASONS.includes(r))
  );
}

/** Lo que queda del grupo tras enlazar parte; null si no queda nada. */
function remainingGroup(group, linkedIds, item) {
  const vehicles = (group.vehicles || []).filter((v) => !linkedIds.includes(v.id));
  if (vehicles.length === 0) return null;
  return {
    ...group,
    vehicles,
    vehicle_ids: vehicles.map((v) => v.id),
    vehicle_count: vehicles.length,
    user_count: new Set(vehicles.map((v) => v.owner).filter(Boolean)).size,
    candidates: group.candidates.filter((c) => c.id !== item.id),
    partial: true,
  };
}

function ConfidenceBadge({ confidence }) {
  if (confidence === 'high') return <Badge>Segura</Badge>;
  if (confidence === 'review') return <Badge variant="secondary">Por revisar</Badge>;
  return <Badge variant="outline">Sin propuesta</Badge>;
}

function sentence(parts) {
  return parts.map((part, i) => (i === 0 ? part : part.charAt(0).toLowerCase() + part.slice(1))).join(', ');
}

function Reasons({ reasons = [] }) {
  if (!reasons.length) return null;
  const matches = reasons.filter((r) => REASON_LABEL[r]).map((r) => REASON_LABEL[r]);
  const warnings = reasons.filter((r) => WARNING_LABEL[r]).map((r) => WARNING_LABEL[r]);
  return (
    <p className="text-xs text-muted-foreground">
      {sentence(matches)}
      {matches.length > 0 && warnings.length > 0 ? '. ' : null}
      {warnings.length > 0 ? <span className="text-destructive">{sentence(warnings)}</span> : null}
    </p>
  );
}

function CatalogItemSummary({ item, children }) {
  return (
    <div className="min-w-0 flex-1 space-y-0.5 text-left">
      <p className="font-mono text-sm font-medium">{item.reference || 'Sin referencia'}</p>
      <p className="break-words text-sm">
        {[item.manufacturer, item.model_name].filter(Boolean).join(' · ')}
      </p>
      {children}
    </div>
  );
}

function GarageSummary({ group }) {
  return (
    <div className="min-w-0 space-y-1">
      {group.reference ? (
        <p className="font-mono text-sm font-medium">{group.reference}</p>
      ) : (
        <Badge variant="outline">Sin referencia</Badge>
      )}
      <p className="break-words text-sm">{groupName(group)}</p>
      {group.other_models?.length > 0 && (
        <p className="break-words text-xs text-muted-foreground">
          También como: {group.other_models.join(', ')}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        {plural(group.vehicle_count, 'vehículo', 'vehículos')} de{' '}
        {plural(group.user_count, 'usuario', 'usuarios')}
      </p>
    </div>
  );
}

const MISSING_REASON_LABEL = {
  brand_format: 'Mismo formato que otras referencias de la marca',
  several_users: 'La tienen varios usuarios',
};

/** La referencia parece real y ninguna ficha la tiene. */
function MissingSummary({ group }) {
  const best = group.candidates[0];
  const reasons = group.missing_in_catalog.reasons.map((r) => MISSING_REASON_LABEL[r]).filter(Boolean);
  return (
    <div className="min-w-0 space-y-1">
      <Badge variant="secondary">Falta en el catálogo</Badge>
      <p className="text-xs text-muted-foreground">
        {reasons.length ? sentence(reasons) : 'Parece una referencia, pero la marca no tiene otras con ese formato'}
      </p>
      {best && (
        <p className="break-words text-xs text-muted-foreground">
          Lo más parecido: <span className="font-mono">{best.reference}</span> {best.model_name}
        </p>
      )}
    </div>
  );
}

function QueueRow({ group, busy, onLink, onChoose, onCreate }) {
  const missing = !!group.missing_in_catalog;
  const best = group.candidates[0];
  const others = group.candidates.length - 1;
  const several = group.vehicle_count > 1;
  return (
    <li
      aria-label={[group.reference || 'Sin referencia', groupName(group)].join(' ')}
      className="grid gap-3 p-4 md:grid-cols-[minmax(0,2fr)_auto_minmax(0,3fr)_auto] md:items-center"
    >
      <div className="flex min-w-0 items-center gap-3">
        <GaragePhotos photos={group.photos?.slice(0, MAX_ROW_PHOTOS)} name={groupName(group)} />
        <GarageSummary group={group} />
      </div>
      <ArrowRight className="hidden size-4 text-muted-foreground md:block" aria-hidden />
      {missing && <MissingSummary group={group} />}
      {!missing && best && (
        <div className="flex min-w-0 items-center gap-3">
          <CatalogPhoto item={best} />
          <CatalogItemSummary item={best}>
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <ConfidenceBadge confidence={group.confidence} />
              <Reasons reasons={best.reasons} />
            </div>
          </CatalogItemSummary>
        </div>
      )}
      {!missing && !best && (
        <p className="text-sm text-muted-foreground">Ninguna ficha del catálogo se parece.</p>
      )}
      <div className="flex gap-2 md:w-32 md:flex-col">
        {missing && (
          <Button type="button" size="sm" disabled={busy} onClick={() => onCreate(group)}>
            <Plus className="size-4" aria-hidden />
            Crear ficha
          </Button>
        )}
        {!missing && best && (
          <Button
            type="button"
            size="sm"
            variant={group.confidence === 'high' ? 'default' : 'outline'}
            disabled={busy}
            onClick={() => (several ? onChoose(group) : onLink(group, best))}
          >
            <Check className="size-4" aria-hidden />
            {several ? 'Elegir coches' : 'Enlazar'}
          </Button>
        )}
        {(missing || !best || !several) && (
          <Button type="button" size="sm" variant={best || missing ? 'ghost' : 'outline'} disabled={busy} onClick={() => onChoose(group)}>
            {!best || missing ? 'Buscar ficha' : others > 0 ? `Ver ${others} más` : 'Elegir otra'}
          </Button>
        )}
      </div>
    </li>
  );
}

function ChooseItemDialog({ group, busy, onClose, onLink }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState(null);
  const [selected, setSelected] = useState(null);
  const [vehicleIds, setVehicleIds] = useState([]);

  useEffect(() => {
    setQuery('');
    // Tras enlazar una parte, el resto era otro coche: que la ficha se elija a propósito.
    setSelected(group?.partial ? null : (group?.candidates[0] ?? null));
    setVehicleIds(group?.vehicle_ids ?? []);
  }, [group]);

  useEffect(() => {
    const q = query.trim();
    setError(null);
    setResults(null);
    if (q.length < 2) {
      setSearching(false);
      return undefined;
    }
    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const { data } = await api.get('/admin/catalog-link-queue/search', { params: { q } });
        if (!cancelled) setResults(data.items || []);
      } catch (err) {
        if (!cancelled) setError(errorText(err, 'No se pudo buscar en el catálogo'));
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, SEARCH_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  const showingSearch = query.trim().length >= 2;
  const options = showingSearch ? results || [] : group?.candidates || [];

  return (
    <Dialog open={!!group} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Elegir ficha del catálogo</DialogTitle>
          <DialogDescription>
            {group?.vehicle_count > 1
              ? 'Marca solo los coches que son el de la ficha. El resto sigue pendiente. '
              : ''}
            Los datos técnicos vacíos de cada vehículo se rellenan con los de la ficha.
          </DialogDescription>
        </DialogHeader>
        {group && (
          <div className="min-w-0 space-y-4">
            <div className="flex items-center gap-3 rounded-md border bg-muted/30 p-3">
              {group.vehicle_count === 1 && (
                <GaragePhotos
                  photos={group.photos?.filter((p) => group.vehicle_ids.includes(p.vehicle_id))}
                  name={groupName(group)}
                />
              )}
              <GarageSummary group={group} />
            </div>
            <VehiclePicker group={group} selected={vehicleIds} onChange={setVehicleIds} />
            <div className="space-y-2">
              <Label htmlFor="catalog-link-search">Buscar en el catálogo</Label>
              <Input
                id="catalog-link-search"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Referencia, marca o modelo"
                maxLength={SEARCH_MAX}
                autoComplete="off"
              />
            </div>
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            <div className="space-y-2">
              <p className="text-sm font-medium">{showingSearch ? 'Resultados' : 'Propuestas'}</p>
              {searching && <Skeleton className="h-16 w-full" />}
              {!searching && !error && options.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  {showingSearch
                    ? 'Ninguna ficha coincide con la búsqueda.'
                    : 'No hay propuestas. Busca por referencia, marca o modelo.'}
                </p>
              )}
              <div className="max-h-72 space-y-2 overflow-y-auto">
                {options.map((item) => {
                  const active = selected?.id === item.id;
                  return (
                    <div key={item.id} className="flex items-center gap-3">
                      <CatalogPhoto item={item} />
                      <Button
                        type="button"
                        variant="outline"
                        aria-pressed={active}
                        className={cn(
                          'h-auto min-w-0 flex-1 justify-start whitespace-normal p-3 font-normal',
                          active && 'border-primary bg-accent',
                        )}
                        onClick={() => setSelected(item)}
                      >
                        <CatalogItemSummary item={item}>
                          <Reasons reasons={item.reasons} />
                        </CatalogItemSummary>
                      </Button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
        <DialogFooter className="gap-2 sm:items-center">
          {selected && (
            <p className="text-sm text-muted-foreground sm:mr-auto">
              Elegida: <span className="font-mono">{selected.reference}</span>
            </p>
          )}
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="button" disabled={!selected || vehicleIds.length === 0 || busy} onClick={() => onLink(group, selected, vehicleIds)}>
            {busy ? 'Enlazando…' : `Enlazar ${plural(vehicleIds.length, 'vehículo', 'vehículos')}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Vehículos de garaje sin ficha de catálogo, con la ficha propuesta para cada grupo. */
export default function CatalogLinkQueue({ onLinked }) {
  const [searchInput, setSearchInput] = useState(readSearchFromUrl);
  const [filters, setFilters] = useState(() => ({
    q: readSearchFromUrl(),
    tab: 'all',
    missingReference: false,
    page: 1,
  }));
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [choosing, setChoosing] = useState(null);
  const [creating, setCreating] = useState(null);
  const [confirmingBulk, setConfirmingBulk] = useState(false);
  const lastRequest = useRef(0);

  const load = useCallback(
    async ({ refresh = false } = {}) => {
      lastRequest.current += 1;
      const request = lastRequest.current;
      setLoading(true);
      setError(null);
      try {
        const { data: res } = await api.get('/admin/catalog-link-queue', {
          params: {
            limit: PAGE_SIZE,
            offset: (filters.page - 1) * PAGE_SIZE,
            ...(filters.tab !== 'all' ? { confidence: filters.tab } : {}),
            ...(filters.missingReference ? { missing_reference: 'true' } : {}),
            ...(filters.q ? { q: filters.q } : {}),
            ...(refresh ? { refresh: 'true' } : {}),
          },
        });
        if (request !== lastRequest.current) return;
        const pages = Math.max(1, Math.ceil(res.total / PAGE_SIZE));
        if (filters.page > pages) {
          setFilters((f) => ({ ...f, page: pages }));
          return;
        }
        setData(res);
      } catch (err) {
        if (request !== lastRequest.current) return;
        setError(errorText(err, 'No se pudo cargar el listado'));
        setData(null);
      } finally {
        if (request === lastRequest.current) setLoading(false);
      }
    },
    [filters],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const changeFilters = (patch) => setFilters((f) => ({ ...f, page: 1, ...patch }));

  const applySearch = (value) => {
    const q = value.trim().slice(0, SEARCH_MAX);
    setSearchInput(q);
    writeSearchToUrl(q);
    changeFilters({ q });
  };

  const link = async (pairs, { next = null } = {}) => {
    setBusy(true);
    try {
      const { data: res } = await api.post('/admin/catalog-link-queue/link', {
        links: pairs.map(({ group, item, vehicleIds }) => ({
          vehicle_ids: vehicleIds ?? group.vehicle_ids,
          catalog_item_id: item.id,
        })),
      });
      const linked = plural(res.updated_count, 'vehículo enlazado', 'vehículos enlazados');
      if (res.failed_count > 0) {
        toast.error(`${linked}. ${plural(res.failed_count, 'grupo ha fallado', 'grupos han fallado')}.`);
      } else if (res.updated_count === 0) {
        toast.info('Esos vehículos ya tenían ficha.');
      } else {
        toast.success(`${linked}.`);
      }
      setChoosing(next);
      setCreating(null);
      setConfirmingBulk(false);
      onLinked?.();
      await load();
    } catch (err) {
      toast.error(errorText(err, 'No se pudo enlazar'));
    } finally {
      setBusy(false);
    }
  };

  const linkOne = (group, item, vehicleIds = group.vehicle_ids) =>
    void link([{ group, item, vehicleIds }], { next: remainingGroup(group, vehicleIds, item) });

  const rows = data?.rows || [];
  const sure = rows.filter(canLinkUnseen);
  const totalPages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;
  const filtered = !!filters.q || filters.missingReference;

  return (
    <Card>
      <CardHeader className="space-y-0">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2 text-base">
              <Link2 className="size-4 text-muted-foreground" aria-hidden />
              Asignar vehículos al catálogo
            </CardTitle>
            <CardDescription>
              {data
                ? `${plural(data.vehicles_pending, 'vehículo sin ficha', 'vehículos sin ficha')}, con o sin referencia. No depende del periodo de arriba.`
                : 'Vehículos sin ficha, con o sin referencia. No depende del periodo de arriba.'}
            </CardDescription>
          </div>
          <Button type="button" variant="outline" size="sm" disabled={loading || busy} onClick={() => void load({ refresh: true })}>
            <RefreshCw className={cn('size-4', loading && 'animate-spin')} aria-hidden />
            Recalcular
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            applySearch(searchInput);
          }}
        >
          <div className="min-w-[220px] max-w-sm flex-1 space-y-2">
            <Label htmlFor="catalog-queue-search">Buscar en los garajes</Label>
            <Input
              id="catalog-queue-search"
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Referencia, marca o modelo"
              maxLength={SEARCH_MAX}
              autoComplete="off"
            />
          </div>
          <Button type="submit" variant="secondary">
            <Search className="size-4" aria-hidden />
            Buscar
          </Button>
          {filters.q && (
            <Button type="button" variant="ghost" onClick={() => applySearch('')}>
              Limpiar
            </Button>
          )}
          <div className="flex h-9 items-center gap-2">
            <Switch
              id="catalog-queue-missing-ref"
              checked={filters.missingReference}
              onCheckedChange={(v) => changeFilters({ missingReference: !!v })}
            />
            <Label htmlFor="catalog-queue-missing-ref" className="cursor-pointer font-normal">
              Solo sin referencia
            </Label>
          </div>
        </form>

        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <Tabs value={filters.tab} onValueChange={(tab) => changeFilters({ tab })}>
            <TabsList className="h-auto flex-wrap justify-start">
              {TABS.map(({ value, label }) => (
                <TabsTrigger key={value} value={value}>
                  {label}
                  {data && <span className="ml-1.5 tabular-nums text-muted-foreground">{data.counts[value]}</span>}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          {sure.length > 1 && (
            <Button type="button" size="sm" disabled={busy || loading} onClick={() => setConfirmingBulk(true)}>
              <Check className="size-4" aria-hidden />
              Enlazar las {sure.length} con la misma referencia
            </Button>
          )}
        </div>

        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {loading && !data && (
          <div className="space-y-2" role="status" aria-label="Cargando propuestas">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-24 w-full" />
            ))}
          </div>
        )}

        {data && rows.length === 0 && (
          <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
            {filtered
              ? 'Ningún vehículo pendiente coincide con estos filtros.'
              : EMPTY_TEXT[filters.tab] || 'Todos los vehículos tienen ficha.'}
          </p>
        )}

        {rows.length > 0 && (
          <ul className={cn('divide-y rounded-md border', loading && 'opacity-60')} aria-busy={loading}>
            {rows.map((group) => (
              <QueueRow key={group.key} group={group} busy={busy || loading} onLink={linkOne} onChoose={setChoosing} onCreate={setCreating} />
            ))}
          </ul>
        )}

        {totalPages > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              Página {filters.page} de {totalPages}
            </p>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={filters.page <= 1 || loading}
                onClick={() => setFilters((f) => ({ ...f, page: f.page - 1 }))}
              >
                Anterior
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={filters.page >= totalPages || loading}
                onClick={() => setFilters((f) => ({ ...f, page: f.page + 1 }))}
              >
                Siguiente
              </Button>
            </div>
          </div>
        )}
      </CardContent>

      <ChooseItemDialog group={choosing} busy={busy} onClose={() => setChoosing(null)} onLink={linkOne} />

      <CatalogCreateItemDialog
        group={creating}
        busy={busy}
        onClose={() => setCreating(null)}
        onCreated={(group, item, vehicleIds) => link([{ group, item, vehicleIds }])}
      />

      <AlertDialog open={confirmingBulk} onOpenChange={setConfirmingBulk}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Enlazar {plural(sure.length, 'vehículo', 'vehículos')}?</AlertDialogTitle>
            <AlertDialogDescription>
              Son los que tienen la misma referencia que su ficha propuesta. Los grupos de varios coches y los
              que solo coinciden por el nombre no se incluyen: revísalos con su foto. No se puede deshacer en
              bloque.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={(e) => {
                e.preventDefault();
                void link(sure.map((group) => ({ group, item: group.candidates[0] })));
              }}
            >
              {busy ? 'Enlazando…' : 'Enlazar'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
