import React, { useEffect, useState } from 'react';
import { useAdminPagedList } from '../../../hooks/useAdminPagedList';
import { cn } from '../../../lib/utils';
import { formatNumber } from '../../../utils/platformMetrics';
import { CAR_SORTS, CAR_VIEWS, formatMoney, plural } from '../../../utils/slotIntelligence';
import CatalogBrandSelect from '../../CatalogBrandSelect';
import PageRangePagination from '../../PageRangePagination';
import { Alert, AlertDescription } from '../../ui/alert';
import { Button } from '../../ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card';
import { Input } from '../../ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select';
import { Skeleton } from '../../ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table';
import CarIdentity from './CarIdentity';
import PriceGap from './PriceGap';

const SEARCH_DELAY_MS = 350;

/** En el móvil solo cabe una cifra: la que ordena la lista. */
const PHONE_COLUMN = { seekers: 'seekers', paid: 'paid', cheaper: 'shop', dearer: 'shop' };

function OptionSelect({ label, options, value, onChange, className }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className={className} aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Fichas con dueños, ofertas o búsquedas. Los filtros viven en la URL de la página. */
export default function IntelligenceCarsTab({ range, filters, onFiltersChange, onOpenCar }) {
  const { view, sort, brand } = filters;
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => setSearch(draft.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [draft]);

  const list = useAdminPagedList(
    '/admin/slot-intelligence/cars',
    { from: range.from.toISOString(), to: range.to.toISOString(), search, brand_id: brand, view, sort },
    { errorMessage: 'No se han podido cargar los coches' },
  );
  const { data } = list;
  const phoneColumn = PHONE_COLUMN[sort] || 'owners';
  const figureClass = (column) => cn('text-right tabular-nums', column !== phoneColumn && 'hidden sm:table-cell');
  const rows = data?.rows ?? [];

  return (
    <Card>
      <CardHeader className="space-y-3">
        <div className="space-y-1.5">
          <CardTitle className="text-base">Coches</CardTitle>
          <CardDescription>
            «Pagado» es la mediana de lo que los usuarios apuntaron en su coche, sin contar los modificados. Se compara
            con la tienda a partir de 3 precios.
          </CardDescription>
        </div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <Input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Buscar modelo o referencia"
            aria-label="Buscar modelo o referencia"
            autoComplete="off"
          />
          <CatalogBrandSelect
            id="intelligence-brand"
            showLabel={false}
            emptyOptionLabel="Todas las marcas"
            required={false}
            value={brand}
            onChange={(value) => onFiltersChange({ brand: value })}
          />
          <OptionSelect
            label="Qué coches"
            options={CAR_VIEWS}
            value={view}
            onChange={(value) => onFiltersChange({ view: value })}
            className="w-full"
          />
          <OptionSelect
            label="Orden"
            options={CAR_SORTS}
            value={sort}
            onChange={(value) => onFiltersChange({ sort: value })}
            className="w-full"
          />
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {list.error && (
          <Alert variant="destructive">
            <AlertDescription>{list.error}</AlertDescription>
          </Alert>
        )}
        {!data && list.loading && <Skeleton className="h-80 w-full" role="status" aria-label="Cargando coches" />}
        {data?.ready && rows.length === 0 && (
          <p className="py-8 text-center text-sm text-muted-foreground">Ningún coche cumple estos filtros.</p>
        )}
        {rows.length > 0 && (
          <>
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {plural(data.total, 'coche', 'coches')}
            </p>
            <div className={list.loading ? 'opacity-60 transition-opacity' : undefined} aria-busy={list.loading}>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Coche</TableHead>
                    <TableHead className={figureClass('owners')}>Dueños</TableHead>
                    <TableHead className={figureClass('seekers')}>Lo buscan</TableHead>
                    <TableHead className={figureClass('paid')}>Pagado</TableHead>
                    <TableHead className={figureClass('shop')}>En tienda</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((car) => (
                    <TableRow key={car.catalog_item_id}>
                      <TableCell className="p-1">
                        <Button
                          type="button"
                          variant="ghost"
                          className="h-auto w-full justify-start whitespace-normal px-2 py-2"
                          onClick={() => onOpenCar(car.catalog_item_id)}
                        >
                          <CarIdentity car={car} />
                        </Button>
                      </TableCell>
                      <TableCell className={figureClass('owners')}>
                        <span className="font-medium">{formatNumber(car.owners)}</span>
                        {car.new_owners > 0 && (
                          <span className="block whitespace-nowrap text-xs text-muted-foreground">
                            +{formatNumber(car.new_owners)} en el periodo
                          </span>
                        )}
                      </TableCell>
                      <TableCell className={figureClass('seekers')}>
                        {car.seekers ? formatNumber(car.seekers) : '—'}
                        {car.seek_max != null && (
                          <span className="block whitespace-nowrap text-xs text-muted-foreground">
                            hasta {formatMoney(car.seek_max)}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className={figureClass('paid')}>
                        {formatMoney(car.paid_median)}
                        {car.paid_n > 0 && (
                          <span className="block text-xs text-muted-foreground">
                            {plural(car.paid_n, 'precio', 'precios')}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className={figureClass('shop')}>
                        {car.shops === 0 ? '—' : car.shop_min == null ? 'Sin precio en euros' : formatMoney(car.shop_min)}
                        <PriceGap value={car.price_gap_pct} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <PageRangePagination
              page={list.page}
              totalPages={data.total_pages}
              onPageChange={list.setPage}
              disabled={list.loading}
            />
          </>
        )}
      </CardContent>
    </Card>
  );
}
