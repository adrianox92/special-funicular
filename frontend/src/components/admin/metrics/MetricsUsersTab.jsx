import React from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table';
import { formatDateTime, formatPercent, percent } from '../../../utils/platformMetrics';

function monthLabel(month) {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
}

function Share({ part, total }) {
  return (
    <TableCell className="text-right tabular-nums">
      {formatPercent(percent(part, total))}
      <span className="ml-1 text-xs text-muted-foreground">({part})</span>
    </TableCell>
  );
}

export default function MetricsUsersTab({ cohorts = [], topUsers = [] }) {
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Qué hacen según el mes de registro</CardTitle>
          <CardDescription>
            Si los meses recientes tienen mejores porcentajes, la bienvenida está funcionando. No depende del periodo.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Registro</TableHead>
                <TableHead className="text-right">Usuarios</TableHead>
                <TableHead className="text-right">Con coche</TableHead>
                <TableHead className="text-right">Con sesión</TableHead>
                <TableHead className="text-right">Con sesión en 30 días</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {cohorts.map((c) => (
                <TableRow key={c.month}>
                  <TableCell className="whitespace-nowrap first-letter:uppercase">{monthLabel(c.month)}</TableCell>
                  <TableCell className="text-right tabular-nums">{c.registered}</TableCell>
                  <Share part={c.with_vehicle} total={c.registered} />
                  <Share part={c.with_session} total={c.registered} />
                  <Share part={c.with_session_30d} total={c.registered} />
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Usuarios con más actividad</CardTitle>
          <CardDescription>Los 20 que más coches y sesiones han añadido en el periodo.</CardDescription>
        </CardHeader>
        <CardContent>
          {topUsers.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sin actividad en este periodo.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Usuario</TableHead>
                  <TableHead className="text-right">Coches</TableHead>
                  <TableHead className="text-right">Sesiones</TableHead>
                  <TableHead className="text-right">Última actividad</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {topUsers.map((u) => (
                  <TableRow key={u.user_id}>
                    <TableCell className="max-w-[16rem] truncate">{u.email || '—'}</TableCell>
                    <TableCell className="text-right tabular-nums">{u.vehicles}</TableCell>
                    <TableCell className="text-right tabular-nums">{u.sessions}</TableCell>
                    <TableCell className="whitespace-nowrap text-right text-muted-foreground">
                      {formatDateTime(u.last_at)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
