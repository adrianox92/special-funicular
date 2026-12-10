import React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Copy, History, PackagePlus, Pen, Trash2, Wrench } from 'lucide-react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from './ui/table';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { formatCurrencyEur, formatHistoryDate, formatInventoryCategory } from '../utils/formatUtils';
import { inventoryLineStockValue, partStockValue } from '../utils/inventoryStockValue';

function IconAction({ title, onClick, children, destructive = false }) {
  return (
    <Button
      variant="ghost"
      size="icon"
      type="button"
      className={
        destructive
          ? 'h-8 w-8 shrink-0 text-destructive hover:bg-destructive/10 hover:text-destructive'
          : 'h-8 w-8 shrink-0'
      }
      title={title}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

function MountedLinks({ entries, separatorAnd, separatorComma }) {
  if (!entries.length) return '—';
  return entries.map((entry, idx) => (
    <span key={entry.key}>
      {idx > 0 ? (idx === entries.length - 1 ? separatorAnd : separatorComma) : ''}
      <Link to={`/vehicles/${entry.vehicleId}`} className="font-medium text-primary hover:underline">
        {entry.label}
      </Link>
      {entry.suffix || ''}
    </span>
  ));
}

function moneyOrDash(value, hasPrice) {
  if (!hasPrice) return '—';
  return formatCurrencyEur(value);
}

/**
 * Vista tabla del inventario. `mode` es `parts` o `stock`.
 */
export default function InventoryTable({
  mode,
  parts = [],
  items = [],
  onRestock,
  onHistory,
  onMount,
  onEdit,
  onDuplicate,
  onDelete,
  isLowStock,
  unitLabel,
}) {
  const { t } = useTranslation('inventory');
  const separatorAnd = t('list.separatorAnd');
  const separatorComma = t('list.separatorComma');

  if (mode === 'parts') {
    return (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('table.name')}</TableHead>
            <TableHead>{t('table.reference')}</TableHead>
            <TableHead>{t('table.category')}</TableHead>
            <TableHead>{t('table.manufacturer')}</TableHead>
            <TableHead>{t('table.inStock')}</TableHead>
            <TableHead>{t('table.mountedQty')}</TableHead>
            <TableHead>{t('table.stockValue')}</TableHead>
            <TableHead>{t('table.mountedOn')}</TableHead>
            <TableHead className="text-right">{t('table.actions')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {parts.map((view) => {
            const p = view.part;
            const stockLine = (view.inventory_lines || []).find((line) => Number(line.quantity) > 0);
            const mounted = (view.mounted_in || []).map((m) => ({
              key: `${m.component_id}-${m.vehicle.id}`,
              vehicleId: m.vehicle.id,
              label: `${m.vehicle.manufacturer || ''} ${m.vehicle.model || ''}`.trim(),
              suffix: m.mounted_qty > 1 ? ` (${m.mounted_qty})` : '',
            }));
            return (
              <TableRow key={p.id}>
                <TableCell className="font-medium">{p.name}</TableCell>
                <TableCell className="font-mono text-xs">{p.reference || '—'}</TableCell>
                <TableCell>
                  <Badge variant="secondary">{formatInventoryCategory(p.category)}</Badge>
                </TableCell>
                <TableCell>{p.manufacturer || '—'}</TableCell>
                <TableCell>
                  <span className="font-medium">{view.stock_qty}</span>
                  {view.low_stock ? (
                    <Badge variant="destructive" className="ml-2">{t('badges.lowStock')}</Badge>
                  ) : null}
                  {Number(view.stock_qty) === 0 && Number(view.mounted_qty) > 0 ? (
                    <Badge variant="outline" className="ml-2">{t('badges.mountedOnly')}</Badge>
                  ) : null}
                </TableCell>
                <TableCell>{view.mounted_qty}</TableCell>
                <TableCell className="tabular-nums">{formatCurrencyEur(partStockValue(view))}</TableCell>
                <TableCell className="max-w-[16rem] text-xs text-muted-foreground">
                  <MountedLinks entries={mounted} separatorAnd={separatorAnd} separatorComma={separatorComma} />
                </TableCell>
                <TableCell>
                  <div className="flex justify-end gap-0.5" role="toolbar" aria-label={t('a11y.partToolbar')}>
                    <IconAction title={t('actions.restock')} onClick={() => onRestock(view)}>
                      <PackagePlus className="size-4" />
                    </IconAction>
                    <IconAction title={t('actions.history')} onClick={() => onHistory(view)}>
                      <History className="size-4" />
                    </IconAction>
                    {stockLine ? (
                      <IconAction title={t('actions.mount')} onClick={() => onMount(view)}>
                        <Wrench className="size-4" />
                      </IconAction>
                    ) : null}
                    <IconAction title={t('actions.editPart')} onClick={() => onEdit(view)}>
                      <Pen className="size-4" />
                    </IconAction>
                  </div>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    );
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t('table.name')}</TableHead>
          <TableHead>{t('table.reference')}</TableHead>
          <TableHead>{t('table.category')}</TableHead>
          <TableHead>{t('table.quantity')}</TableHead>
          <TableHead>{t('table.unitPrice')}</TableHead>
          <TableHead>{t('table.lineTotal')}</TableHead>
          <TableHead>{t('table.purchaseDate')}</TableHead>
          <TableHead>{t('table.mountedOn')}</TableHead>
          <TableHead className="text-right">{t('table.actions')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((item) => {
          const hasPrice = item.purchase_price != null && item.purchase_price !== '';
          const mounted = (item.mounted_vehicles || []).map((v) => ({
            key: v.id,
            vehicleId: v.id,
            label: `${v.manufacturer || ''} ${v.model || ''}`.trim(),
          }));
          return (
            <TableRow key={item.id}>
              <TableCell className="font-medium">{item.name}</TableCell>
              <TableCell className="font-mono text-xs">{item.reference || '—'}</TableCell>
              <TableCell>
                <Badge variant="secondary">{formatInventoryCategory(item.category)}</Badge>
              </TableCell>
              <TableCell>
                <span className="font-medium">
                  {item.quantity} {unitLabel ? unitLabel(item.unit) : item.unit}
                </span>
                {isLowStock?.(item) ? (
                  <Badge variant="destructive" className="ml-2">{t('badges.lowStock')}</Badge>
                ) : null}
              </TableCell>
              <TableCell className="tabular-nums">{moneyOrDash(item.purchase_price, hasPrice)}</TableCell>
              <TableCell className="tabular-nums">
                {formatCurrencyEur(inventoryLineStockValue(item.purchase_price, item.quantity))}
              </TableCell>
              <TableCell>{item.purchase_date ? formatHistoryDate(item.purchase_date) : '—'}</TableCell>
              <TableCell className="max-w-[16rem] text-xs text-muted-foreground">
                <MountedLinks entries={mounted} separatorAnd={separatorAnd} separatorComma={separatorComma} />
              </TableCell>
              <TableCell>
                <div className="flex justify-end gap-0.5" role="toolbar" aria-label={t('a11y.itemToolbar')}>
                  <IconAction title={t('actions.restock')} onClick={() => onRestock(item)}>
                    <PackagePlus className="size-4" />
                  </IconAction>
                  <IconAction title={t('actions.history')} onClick={() => onHistory(item)}>
                    <History className="size-4" />
                  </IconAction>
                  {Number(item.quantity) > 0 ? (
                    <IconAction title={t('actions.mount')} onClick={() => onMount(item)}>
                      <Wrench className="size-4" />
                    </IconAction>
                  ) : null}
                  <IconAction title={t('actions.edit')} onClick={() => onEdit(item)}>
                    <Pen className="size-4" />
                  </IconAction>
                  <IconAction title={t('actions.duplicate')} onClick={() => onDuplicate(item)}>
                    <Copy className="size-4" />
                  </IconAction>
                  <IconAction title={t('actions.delete')} onClick={() => onDelete(item)} destructive>
                    <Trash2 className="size-4" />
                  </IconAction>
                </div>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
