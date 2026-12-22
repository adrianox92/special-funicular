import React, { useEffect, useState } from 'react';
import api from '../../../lib/axios';
import { Alert, AlertDescription } from '../../ui/alert';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card';
import { Skeleton } from '../../ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table';
import { formatDateTime, formatNumber } from '../../../utils/platformMetrics';

const OUTCOME = {
  found: 'Encontrada',
  not_found: 'No encontrada',
  ambiguous: 'Ambigua',
  rate_limited: 'Límite por minuto',
  daily_limited: 'Límite diario',
};

function SaveErrorsCard({ errors, total }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Errores al guardar coches</CardTitle>
        <CardDescription>{formatNumber(total)} en el periodo. Se muestran los 10 más repetidos.</CardDescription>
      </CardHeader>
      <CardContent>
        {errors.length === 0 ? (
          <p className="text-sm text-muted-foreground">Ningún error en este periodo.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Error</TableHead>
                <TableHead className="text-right">Veces</TableHead>
                <TableHead className="text-right">Usuarios</TableHead>
                <TableHead className="text-right">Último</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {errors.map((e) => (
                <TableRow key={`${e.route}|${e.status}|${e.message}`}>
                  <TableCell className="min-w-[14rem] break-words">
                    {e.message || 'Sin mensaje'}
                    <span className="block font-mono text-xs text-muted-foreground">
                      {e.status} · {e.route}
                    </span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{e.count}</TableCell>
                  <TableCell className="text-right tabular-nums">{e.users}</TableCell>
                  <TableCell className="whitespace-nowrap text-right text-muted-foreground">
                    {formatDateTime(e.last_at)}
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

function McpUsageCard() {
  const [usage, setUsage] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    api
      .get('/admin/mcp-catalog-usage')
      .then(({ data }) => !cancelled && setUsage(data))
      .catch((err) => !cancelled && setError(err.response?.data?.error || err.message || 'No se pudo cargar'));
    return () => {
      cancelled = true;
    };
  }, []);

  const users = usage?.users || [];
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Consultas de asistentes al catálogo (MCP)</CardTitle>
        <CardDescription>
          Últimas 24 horas{usage?.ready ? `: ${formatNumber(usage.lookups_24h ?? 0)}` : ''}. Máximo 10 por minuto y
          100 al día por cuenta.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {!usage && !error && <Skeleton className="h-16 w-full" />}
        {usage && !usage.ready && (
          <p className="text-sm text-muted-foreground">
            Falta la tabla de registro. Ejecuta{' '}
            <span className="font-mono">backend/scripts/create-mcp-catalog-usage.sql</span> en Supabase.
          </p>
        )}
        {usage?.ready && users.length === 0 && (
          <p className="text-sm text-muted-foreground">Nadie ha consultado el catálogo en las últimas 24 horas.</p>
        )}
        {usage?.ready && users.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Cuenta</TableHead>
                <TableHead className="text-right">Consultas</TableHead>
                <TableHead className="text-right">Referencias</TableHead>
                <TableHead>Última</TableHead>
                <TableHead>Resultado</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.map((row) => (
                <TableRow key={row.user_id}>
                  <TableCell className="max-w-[16rem] truncate">{row.email || row.user_id}</TableCell>
                  <TableCell className="text-right tabular-nums">{row.lookups}</TableCell>
                  <TableCell className="text-right tabular-nums">{row.distinct_refs}</TableCell>
                  <TableCell className="max-w-[14rem] truncate">
                    {row.last_reference} · {row.last_manufacturer}
                  </TableCell>
                  <TableCell>{OUTCOME[row.last_outcome] || row.last_outcome || '—'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

export default function MetricsSystemTab({ overview }) {
  return (
    <div className="space-y-6">
      {overview && <SaveErrorsCard errors={overview.save_errors || []} total={overview.save_errors_total ?? 0} />}
      <McpUsageCard />
    </div>
  );
}
