import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ExternalLink, Link2, PlusCircle, Search, Sparkles, X } from 'lucide-react';
import { toast } from 'sonner';
import api from '../lib/axios';
import CatalogBrandSelect from './CatalogBrandSelect';
import { CatalogPhoto } from './admin/PhotoThumb';
import ListPager from './admin/ListPager';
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
import { Checkbox } from './ui/checkbox';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { Spinner } from './ui/spinner';

const API = '/admin/catalog-news';
const PAGE_SIZE = 24;
const SEARCH_DELAY_MS = 300;

const fmt = (n) => Number(n || 0).toLocaleString('es-ES');
const cars = (n) => `${fmt(n)} ${n === 1 ? 'coche' : 'coches'}`;
const sheets = (n) => `${fmt(n)} ${n === 1 ? 'ficha' : 'fichas'}`;
const errorText = (e, fallback) => e.response?.data?.error || e.message || fallback;
/** Se puede crear sin abrirla: tiene los datos obligatorios y no se confunde con otra ficha. */
const isComplete = (item) => Boolean(item.manufacturer_id && item.model_name && !item.similar);

function ShopLink({ shop }) {
  const price = shop.price == null
    ? ''
    : ` · ${Number(shop.price).toLocaleString('es-ES', { style: 'currency', currency: shop.currency || 'EUR' })}`;
  return (
    <a
      href={shop.url}
      target="_blank"
      rel="noopener noreferrer"
      title={shop.name}
      className="inline-flex items-center gap-1 underline underline-offset-4"
    >
      {shop.shop}{price}{shop.in_stock === false ? ' · sin stock' : ''}
      <ExternalLink className="size-3" aria-hidden />
    </a>
  );
}

function NewsItem({ item, checked, busy, onCheck, onCreate, onDismiss, onLink }) {
  const checkId = `news-${item.id}`;
  return (
    <li className="flex gap-3 rounded-md border p-3">
      <Checkbox id={checkId} className="mt-0.5" checked={checked} onCheckedChange={onCheck} />
      <div className="min-w-0 flex-1 space-y-2">
        <div>
          <Label htmlFor={checkId} className="break-words leading-snug">{item.model_name || item.shop_name}</Label>
          <div className="mt-1 flex flex-wrap items-center gap-1">
            <span className="font-mono text-xs">{item.reference}</span>
            {item.manufacturer
              ? <Badge variant="secondary">{item.manufacturer}</Badge>
              : <Badge variant="outline">Sin marca</Badge>}
            {item.vehicle_type ? <Badge variant="outline">{item.vehicle_type}</Badge> : null}
            {item.dorsal ? <Badge variant="outline">Dorsal {item.dorsal}</Badge> : null}
          </div>
        </div>
        <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {item.shops.map((shop) => <ShopLink key={shop.shop} shop={shop} />)}
        </p>
        {item.similar ? (
          <div className="flex flex-wrap items-center gap-2 rounded-md bg-muted p-2 text-xs">
            <CatalogPhoto item={item.similar} />
            <span className="min-w-0 flex-1 basis-40 break-words">
              Se parece a {item.similar.manufacturer} {item.similar.reference} · {item.similar.model_name}
            </span>
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onLink}>
              <Link2 className="size-3.5" aria-hidden />
              Es la misma
            </Button>
          </div>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onCreate}>
            <PlusCircle className="size-3.5" aria-hidden />
            Revisar y crear
          </Button>
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onDismiss}>
            <X className="size-3.5" aria-hidden />
            Descartar
          </Button>
        </div>
      </div>
    </li>
  );
}

/**
 * Coches que venden las tiendas y no están en el catálogo.
 * @param {(item: object) => void} onCreate abre el formulario de ficha nueva con esos datos
 * @param {number} refreshKey cambia cuando se ha creado una ficha desde ese formulario
 */
export default function AdminCatalogNews({ onCreate, refreshKey = 0 }) {
  const [type, setType] = useState('cars');
  const [brandId, setBrandId] = useState('');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const lastRequest = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setQ(search.trim());
      setPage(1);
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async () => {
    lastRequest.current += 1;
    const request = lastRequest.current;
    try {
      const params = { type, page, ...(brandId ? { brand_id: brandId } : {}), ...(q ? { q } : {}) };
      const { data } = await api.get(API, { params });
      if (request !== lastRequest.current) return;
      // Al vaciar la última página se vuelve a la anterior.
      if (!data.items.length && page > 1) {
        setPage(Math.max(1, Math.ceil(data.total / PAGE_SIZE)));
        return;
      }
      setList(data);
      setSelected(new Set());
      setError('');
    } catch (e) {
      if (request === lastRequest.current) setError(errorText(e, 'Error al cargar las novedades'));
    }
  }, [type, page, brandId, q]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  /** Lanza una acción, avisa del resultado y recarga la lista. */
  const act = async (path, body, fallback, onDone) => {
    setBusy(true);
    try {
      const { data } = await api.post(`${API}/${path}`, body);
      onDone(data);
    } catch (e) {
      toast.error(errorText(e, fallback));
    } finally {
      await load();
      setBusy(false);
    }
  };

  const restore = (ids) => act('restore', { ids }, 'No se pudo deshacer', () => toast.success('Vuelven a estar pendientes'));
  const dismiss = (ids) => act('dismiss', { ids }, 'No se pudo descartar', () => {
    toast.success(ids.length === 1 ? 'Descartado' : `${fmt(ids.length)} descartados`, {
      action: { label: 'Deshacer', onClick: () => restore(ids) },
    });
  });
  const link = (item) => act(`${item.id}/link`, null, 'No se pudo unir a la ficha', () => {
    toast.success(`${item.reference} es ahora una referencia alternativa de ${item.similar.reference}`);
  });
  const createSelected = () => act('create', { ids: [...selected] }, 'No se pudieron crear las fichas', (result) => {
    const notes = [`${sheets(result.created)} ${result.created === 1 ? 'creada' : 'creadas'}`];
    if (result.existing) notes.push(`${fmt(result.existing)} ya existían`);
    if (result.incomplete) notes.push(`${fmt(result.incomplete)} sin marca siguen pendientes`);
    toast.success(notes.join(' · '));
  });

  const toggle = (id, on) => setSelected((current) => {
    const next = new Set(current);
    if (on) next.add(id);
    else next.delete(id);
    return next;
  });
  const items = list?.items ?? [];
  const complete = items.filter(isComplete).map((item) => item.id);
  const changeFilter = (setter) => (value) => {
    setter(value);
    setPage(1);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <Sparkles className="size-5" aria-hidden />
          Novedades
        </CardTitle>
        <CardDescription>
          Coches que venden las tiendas y no tienen ficha. La lista se actualiza cada día. Las fichas se crean sin foto.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-2">
            <Label htmlFor="news-search">Buscar</Label>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                id="news-search"
                className="pl-9"
                placeholder="Referencia o modelo"
                maxLength={80}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                autoComplete="off"
              />
            </div>
          </div>
          <CatalogBrandSelect
            id="news-brand"
            value={brandId}
            onChange={changeFilter(setBrandId)}
            emptyOptionLabel="Todas las marcas"
          />
          <div className="space-y-2">
            <Label htmlFor="news-type">Mostrar</Label>
            <Select value={type} onValueChange={changeFilter(setType)}>
              <SelectTrigger id="news-type"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="cars">Coches</SelectItem>
                <SelectItem value="other">Otros productos</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {error ? (
          <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>
        ) : null}
        {!list && !error ? <Spinner className="mx-auto" /> : null}

        {list && !items.length ? (
          <p className="text-sm text-muted-foreground">
            {q || brandId ? 'No hay novedades con esos filtros.' : 'No hay novedades pendientes. Aparecerán tras la próxima lectura de las tiendas.'}
          </p>
        ) : null}

        {items.length ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <p className="mr-auto text-sm tabular-nums">
                {type === 'cars' ? `${cars(list.total)} sin ficha` : `${fmt(list.total)} productos que no parecen un coche`}
              </p>
              {selected.size ? (
                <>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setSelected(new Set())}>Quitar selección</Button>
                  <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => dismiss([...selected])}>
                    Descartar {fmt(selected.size)}
                  </Button>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button type="button" size="sm" disabled={busy}>Crear {sheets(selected.size)}</Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>¿Crear {sheets(selected.size)}?</AlertDialogTitle>
                        <AlertDialogDescription>
                          Se verán en el catálogo público, sin foto. Las que no tengan marca se quedan pendientes.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancelar</AlertDialogCancel>
                        <AlertDialogAction onClick={createSelected}>Crear</AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </>
              ) : null}
              {!selected.size && type === 'cars' && complete.length ? (
                <Button type="button" variant="outline" size="sm" onClick={() => setSelected(new Set(complete))}>
                  Seleccionar las completas ({fmt(complete.length)})
                </Button>
              ) : null}
            </div>
            <ul className="grid gap-2 lg:grid-cols-2">
              {items.map((item) => (
                <NewsItem
                  key={item.id}
                  item={item}
                  busy={busy}
                  checked={selected.has(item.id)}
                  onCheck={(on) => toggle(item.id, on === true)}
                  onCreate={() => onCreate(item)}
                  onDismiss={() => dismiss([item.id])}
                  onLink={() => link(item)}
                />
              ))}
            </ul>
            <ListPager page={page} total={list.total} pageSize={PAGE_SIZE} onChange={setPage} />
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
