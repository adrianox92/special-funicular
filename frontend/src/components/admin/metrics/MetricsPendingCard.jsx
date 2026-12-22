import React from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { Button } from '../../ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card';
import { formatNumber } from '../../../utils/platformMetrics';

const ROW = 'h-auto w-full justify-between gap-3 rounded-none whitespace-normal px-2 py-2.5 text-left font-normal';

function RowContent({ label, count }) {
  return (
    <>
      <span>{label}</span>
      <span className="flex items-center gap-1 font-medium tabular-nums">
        {formatNumber(count)}
        <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
      </span>
    </>
  );
}

/** Lo que espera una decisión del administrador, con acceso directo. */
export default function MetricsPendingCard({ pending = {}, saveErrors = 0, onOpenTab }) {
  const rows = [
    { key: 'unlinked', label: 'Coches sin ficha de catálogo', count: pending.vehicles_unlinked, tab: 'catalogo' },
    { key: 'inserts', label: 'Fichas nuevas propuestas', count: pending.catalog_inserts, to: '/admin/slot-catalog' },
    { key: 'changes', label: 'Cambios de ficha propuestos', count: pending.catalog_changes, to: '/admin/slot-catalog' },
    { key: 'barcodes', label: 'Códigos de barras sin ficha', count: pending.barcode_misses, to: '/admin/slot-catalog' },
    { key: 'errors', label: 'Errores al guardar coches, en el periodo', count: saveErrors, tab: 'sistema' },
  ];
  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle className="text-base">Pendiente de revisar</CardTitle>
        <CardDescription>A día de hoy.</CardDescription>
      </CardHeader>
      <CardContent className="divide-y">
        {rows.map((row) =>
          row.to ? (
            <Button key={row.key} asChild variant="ghost" className={ROW}>
              <Link to={row.to}>
                <RowContent {...row} />
              </Link>
            </Button>
          ) : (
            <Button key={row.key} type="button" variant="ghost" className={ROW} onClick={() => onOpenTab(row.tab)}>
              <RowContent {...row} />
            </Button>
          ),
        )}
      </CardContent>
    </Card>
  );
}
