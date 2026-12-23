import React, { useEffect, useState } from 'react';
import { MousePointerClick } from 'lucide-react';
import api from '../../../lib/axios';
import { useAdminPagedList } from '../../../hooks/useAdminPagedList';
import { formatDateTime } from '../../../utils/platformMetrics';
import { offerHref } from '../../../utils/offerHref';
import AdminItemFilters from '../../AdminItemFilters';
import PageRangePagination from '../../PageRangePagination';
import { Alert, AlertDescription } from '../../ui/alert';
import { Badge } from '../../ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../ui/select';
import { Spinner } from '../../ui/spinner';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../ui/tabs';

const ALL_SHOPS = '__all__';

function formatInt(value) {
  return Number(value ?? 0).toLocaleString('es-ES');
}

function CatalogItemLabel({ item }) {
  if (!item) return '—';
  return (
    <>
      <span className="font-mono text-xs text-muted-foreground mr-1">{item.reference}</span>
      {[item.manufacturer, item.model_name].filter(Boolean).join(' · ')}
    </>
  );
}

function ClickUser({ user }) {
  if (!user) return <span className="text-muted-foreground">Sin identificar</span>;
  const title = user.name || user.email || 'Usuario registrado';
  return (
    <>
      <span className="block font-medium">{title}</span>
      {user.name && user.email ? (
        <span className="block text-xs text-muted-foreground">{user.email}</span>
      ) : null}
    </>
  );
}

function PagedTable({ list, rows, children }) {
  if (list.error) {
    return (
      <Alert variant="destructive">
        <AlertDescription>{list.error}</AlertDescription>
      </Alert>
    );
  }
  if (!list.data && list.loading) {
    return (
      <div className="flex justify-center py-8">
        <Spinner className="size-5" />
      </div>
    );
  }
  if (rows.length === 0) {
    return (
      <p className="text-sm text-muted-foreground text-center py-8">
        No hay clics con estos filtros.
      </p>
    );
  }
  return (
    <div className="space-y-4">
      <div className="overflow-x-auto" aria-busy={list.loading}>{children}</div>
      <PageRangePagination
        page={list.page}
        totalPages={list.data?.total_pages ?? 1}
        onPageChange={list.setPage}
        disabled={list.loading}
      />
    </div>
  );
}

/** Clics en los enlaces a tiendas durante el periodo de la página: totales, por oferta y quién ha pulsado. */
export default function MetricsShopClicksTab({ range }) {
  const [view, setView] = useState('offers');
  const [shops, setShops] = useState([]);
  const [shopId, setShopId] = useState('');
  const [reference, setReference] = useState('');
  const [brandId, setBrandId] = useState('');
  const [who, setWho] = useState('all');

  useEffect(() => {
    let cancelled = false;
    api.get('/store-listings/admin/shops')
      .then(({ data }) => {
        if (!cancelled) setShops(data.shops ?? []);
      })
      .catch(() => {}); // Sin la lista solo falta el filtro por tienda.
    return () => {
      cancelled = true;
    };
  }, []);

  const filters = {
    from: range?.from.toISOString(),
    to: range?.to.toISOString(),
    shop_id: shopId,
    reference,
    brand_id: brandId,
  };
  const summary = useAdminPagedList('/store-listings/admin/clicks', filters, {
    enabled: Boolean(range),
    errorMessage: 'No se pudieron cargar los clics',
  });
  const log = useAdminPagedList('/store-listings/admin/clicks/log', { ...filters, who }, {
    enabled: Boolean(range) && view === 'log',
    errorMessage: 'No se pudo cargar el detalle de clics',
  });
  const stats = summary.data?.stats ?? [];
  const shopTotals = summary.data?.shops ?? [];
  const totals = summary.data?.totals;
  const clicks = log.data?.clicks ?? [];

  return (
    <Card>
      <CardHeader className="pb-3 space-y-3">
        <CardTitle className="text-base flex items-center gap-2">
          <MousePointerClick className="size-4" aria-hidden />
          Clics en ofertas de tiendas
        </CardTitle>
        <CardDescription>
          Se identifica a quien tenía la sesión abierta en la web al pulsar el enlace. El resto sale como «Sin identificar».
        </CardDescription>
        <div className="flex flex-wrap items-center gap-2">
          <AdminItemFilters
            idPrefix="shop-clicks"
            brandId={brandId}
            onReferenceChange={setReference}
            onBrandChange={setBrandId}
          />
          <Select value={shopId || ALL_SHOPS} onValueChange={(v) => setShopId(v === ALL_SHOPS ? '' : v)}>
            <SelectTrigger className="w-full sm:w-52" aria-label="Filtrar por tienda">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_SHOPS}>Todas las tiendas</SelectItem>
              {shops.map((shop) => (
                <SelectItem key={shop.id} value={shop.id}>{shop.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {totals ? (
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4" data-testid="shop-click-totals">
            {[
              ['Clics', totals.clicks],
              ['Con sesión', totals.user_clicks],
              ['Usuarios distintos', totals.users],
              ['Sin identificar', totals.anonymous_clicks],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="text-xl font-semibold tabular-nums">{formatInt(value)}</dd>
              </div>
            ))}
          </dl>
        ) : null}

        <Tabs value={view} onValueChange={setView}>
          <TabsList className="h-auto flex-wrap justify-start">
            <TabsTrigger value="offers">Por enlace</TabsTrigger>
            <TabsTrigger value="shops">Por tienda</TabsTrigger>
            <TabsTrigger value="log">Quién ha pulsado</TabsTrigger>
          </TabsList>

          <TabsContent value="offers">
            <PagedTable list={summary} rows={stats}>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Enlace</TableHead>
                    <TableHead>Tienda</TableHead>
                    <TableHead>Ítem del catálogo</TableHead>
                    <TableHead className="text-right">Clics</TableHead>
                    <TableHead className="text-right">Con sesión</TableHead>
                    <TableHead className="text-center">En stock</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {stats.map((s) => (
                    <TableRow key={s.offer_id}>
                      <TableCell className="max-w-[12rem]">
                        <a
                          href={offerHref(s.short_code)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-sm font-mono hover:underline"
                        >
                          /go/{s.short_code}
                        </a>
                      </TableCell>
                      <TableCell className="text-sm">{s.shop_name ?? '—'}</TableCell>
                      <TableCell className="text-sm"><CatalogItemLabel item={s.catalog_item} /></TableCell>
                      <TableCell className="text-right tabular-nums font-semibold">{formatInt(s.click_count)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatInt(s.user_click_count)}</TableCell>
                      <TableCell className="text-center">
                        {s.in_stock ? (
                          <Badge variant="default" className="text-xs">Sí</Badge>
                        ) : (
                          <Badge variant="outline" className="text-xs text-muted-foreground">No</Badge>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </PagedTable>
          </TabsContent>

          <TabsContent value="shops">
            {/* Una fila por tienda: no se pagina. */}
            <PagedTable list={{ ...summary, data: summary.data && { total_pages: 1 } }} rows={shopTotals}>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Tienda</TableHead>
                    <TableHead>País</TableHead>
                    <TableHead className="text-right">Clics</TableHead>
                    <TableHead className="text-right">Con sesión</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shopTotals.map((s) => (
                    <TableRow key={s.shop_id}>
                      <TableCell className="text-sm">{s.shop_name}</TableCell>
                      <TableCell className="font-mono text-xs">{s.country_code}</TableCell>
                      <TableCell className="text-right tabular-nums font-semibold">{formatInt(s.click_count)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatInt(s.user_click_count)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </PagedTable>
          </TabsContent>

          <TabsContent value="log" className="space-y-4">
            <Select value={who} onValueChange={setWho}>
              <SelectTrigger className="w-full sm:w-52" aria-label="Filtrar por usuario">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos los clics</SelectItem>
                <SelectItem value="user">Con sesión</SelectItem>
                <SelectItem value="anon">Sin identificar</SelectItem>
              </SelectContent>
            </Select>
            <PagedTable list={log} rows={clicks}>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Fecha</TableHead>
                    <TableHead>Usuario</TableHead>
                    <TableHead>Ítem del catálogo</TableHead>
                    <TableHead>Tienda</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {clicks.map((click) => (
                    <TableRow key={click.id}>
                      <TableCell className="text-sm whitespace-nowrap">{formatDateTime(click.clicked_at)}</TableCell>
                      <TableCell className="text-sm"><ClickUser user={click.user} /></TableCell>
                      <TableCell className="text-sm"><CatalogItemLabel item={click.catalog_item} /></TableCell>
                      <TableCell className="text-sm">{click.shop_name ?? '—'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </PagedTable>
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
}
