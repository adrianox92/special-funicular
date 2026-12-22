import React from 'react';
import { Progress } from '../../ui/progress';
import { formatNumber } from '../../../utils/platformMetrics';

/** Filas con nombre, cifra y barra proporcional a `max` (o a la fila mayor). */
export default function MetricsBarList({ rows, max, empty = 'Sin datos en este periodo.' }) {
  if (!rows.length) return <p className="text-sm text-muted-foreground">{empty}</p>;
  const top = max ?? Math.max(...rows.map((r) => r.value));
  return (
    <ul className="space-y-4">
      {rows.map((row) => (
        <li key={row.key} className="space-y-1.5">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 break-words">{row.label}</span>
            <span className="shrink-0 tabular-nums">
              <span className="font-medium">{row.text ?? formatNumber(row.value)}</span>
              {row.detail && <span className="ml-2 text-xs text-muted-foreground">{row.detail}</span>}
            </span>
          </div>
          <Progress
            value={top > 0 ? (100 * row.value) / top : 0}
            aria-hidden
            className="bg-muted"
            indicatorClassName="bg-[var(--chart-1)]"
          />
        </li>
      ))}
    </ul>
  );
}
