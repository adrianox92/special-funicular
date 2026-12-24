import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUpDown } from 'lucide-react';
import { formatNumber, formatPercent, percent } from '../../../utils/platformMetrics';
import { formatMoney } from '../../../utils/slotIntelligence';
import { Button } from '../../ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table';

const COLUMNS = [
  { key: 'vehicles', label: 'Coches' },
  { key: 'vehicles_new', label: 'Nuevos' },
  { key: 'owners', label: 'Usuarios' },
  { key: 'seekers', label: 'Lo buscan' },
  { key: 'cars_in_shops', label: 'A la venta' },
  { key: 'paid_median', label: 'Precio pagado' },
  { key: 'shop_median', label: 'Precio en tienda' },
  { key: 'coverage', label: 'Con dueño' },
];

export default function IntelligenceBrandsTab({ brands, onOpenBrand }) {
  const [sort, setSort] = useState('vehicles');

  const rows = useMemo(
    () =>
      brands
        .map((b) => ({ ...b, coverage: percent(b.cars_with_owner, b.catalog_items) }))
        .sort((a, b) => (b[sort] ?? -1) - (a[sort] ?? -1) || b.vehicles - a.vehicles),
    [brands, sort],
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Marcas</CardTitle>
        <CardDescription>
          Pulsa una marca para ver sus coches y una columna para ordenar. «Nuevos» son los coches añadidos en el
          periodo, con los del periodo anterior debajo. Los precios son medianas.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">Sin marcas en el catálogo.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Marca</TableHead>
                {COLUMNS.map(({ key, label }) => {
                  const active = sort === key;
                  const Icon = active ? ArrowDown : ArrowUpDown;
                  return (
                    <TableHead key={key} className="px-1 text-right" aria-sort={active ? 'descending' : undefined}>
                      <Button type="button" variant="ghost" size="sm" className="h-8 gap-1 px-2" onClick={() => setSort(key)}>
                        {label}
                        <Icon className={active ? 'size-3.5' : 'size-3.5 opacity-40'} aria-hidden />
                      </Button>
                    </TableHead>
                  );
                })}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((b) => (
                <TableRow key={b.manufacturer_id}>
                  <TableCell>
                    <Button
                      type="button"
                      variant="link"
                      className="h-auto whitespace-nowrap p-0 text-foreground underline"
                      onClick={() => onOpenBrand(b.manufacturer_id)}
                    >
                      {b.brand_name}
                    </Button>
                  </TableCell>
                  <TableCell className="px-3 text-right font-medium tabular-nums">{formatNumber(b.vehicles)}</TableCell>
                  <TableCell className="px-3 text-right tabular-nums">
                    {formatNumber(b.vehicles_new)}
                    <span className="block whitespace-nowrap text-xs text-muted-foreground">
                      antes {formatNumber(b.vehicles_prev)}
                    </span>
                  </TableCell>
                  <TableCell className="px-3 text-right tabular-nums">{formatNumber(b.owners)}</TableCell>
                  <TableCell className="px-3 text-right tabular-nums">{formatNumber(b.seekers)}</TableCell>
                  <TableCell className="px-3 text-right tabular-nums">{formatNumber(b.cars_in_shops)}</TableCell>
                  <TableCell className="whitespace-nowrap px-3 text-right tabular-nums">{formatMoney(b.paid_median)}</TableCell>
                  <TableCell className="whitespace-nowrap px-3 text-right tabular-nums">{formatMoney(b.shop_median)}</TableCell>
                  <TableCell className="whitespace-nowrap px-3 text-right tabular-nums">
                    {formatPercent(b.coverage)}
                    <span className="block text-xs text-muted-foreground">
                      {formatNumber(b.cars_with_owner)} de {formatNumber(b.catalog_items)}
                    </span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
