import React from 'react';
import { Link } from 'react-router-dom';
import { formatNumber, formatPercent, percent } from '../../../utils/platformMetrics';
import { formatMoney } from '../../../utils/slotIntelligence';
import { Badge } from '../../ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table';

export default function IntelligenceShopsTab({ shops, places }) {
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Tiendas conectadas</CardTitle>
          <CardDescription>
            «Más barata» cuenta solo los modelos que también vende otra tienda. Quién pulsa cada enlace está en{' '}
            <Link to="/admin/dashboard?tab=ofertas" className="underline underline-offset-4">
              Métricas
            </Link>
            .
          </CardDescription>
        </CardHeader>
        <CardContent>
          {shops.length === 0 ? (
            <p className="text-sm text-muted-foreground">No hay tiendas activas.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Tienda</TableHead>
                  <TableHead className="text-right">Clics</TableHead>
                  <TableHead className="text-right">En stock</TableHead>
                  <TableHead className="text-right">Solo aquí</TableHead>
                  <TableHead className="text-right">Más barata</TableHead>
                  <TableHead className="text-right">Comprados aquí</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shops.map((s) => (
                  <TableRow key={s.shop_id}>
                    <TableCell className="font-medium">
                      {s.name} <span className="font-mono text-xs font-normal text-muted-foreground">{s.country_code}</span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatNumber(s.clicks.current)}
                      <span className="block whitespace-nowrap text-xs text-muted-foreground">
                        antes {formatNumber(s.clicks.previous)}
                      </span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatNumber(s.cars)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatNumber(s.only_here)}</TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">
                      {s.compared ? formatPercent(percent(s.cheapest, s.compared)) : '—'}
                      {s.compared > 0 && (
                        <span className="block text-xs text-muted-foreground">
                          {formatNumber(s.cheapest)} de {formatNumber(s.compared)}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatNumber(s.vehicles_bought)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Dónde compran los usuarios</CardTitle>
          <CardDescription>
            Lo que apuntan como lugar de compra, con las variantes del mismo nombre juntas. Las más usadas que siguen sin
            conectar son las candidatas a entrar en las ofertas.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {places.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nadie ha apuntado dónde compró sus coches.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Lugar</TableHead>
                  <TableHead className="text-right">Coches</TableHead>
                  <TableHead className="text-right">Usuarios</TableHead>
                  <TableHead className="text-right">Pagado</TableHead>
                  <TableHead>Ofertas</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {places.map((p) => (
                  <TableRow key={p.label}>
                    <TableCell className="break-words font-medium">{p.shop_name || p.label}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatNumber(p.vehicles)}
                      {p.vehicles_new > 0 && (
                        <span className="block whitespace-nowrap text-xs text-muted-foreground">
                          +{formatNumber(p.vehicles_new)} en el periodo
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatNumber(p.users)}</TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">{formatMoney(p.paid_median)}</TableCell>
                    <TableCell>
                      <Badge variant={p.shop_name ? 'secondary' : 'outline'} className="whitespace-nowrap">
                        {p.shop_name ? 'Conectada' : 'Sin conectar'}
                      </Badge>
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
