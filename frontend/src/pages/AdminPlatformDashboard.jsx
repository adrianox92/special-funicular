import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { LayoutDashboard, RefreshCw, Users, UserCheck, Car, Trophy, Timer } from 'lucide-react';
import api from '../lib/axios';
import { useAuth } from '../context/AuthContext';
import { isLicenseAdminUser } from '../lib/licenseAdmin';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Label } from '../components/ui/label';
import { Input } from '../components/ui/input';
import { Alert, AlertDescription } from '../components/ui/alert';
import { Spinner } from '../components/ui/spinner';
import { Badge } from '../components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui/table';
import VehicleCatalogCoverageChart from '../components/charts/VehicleCatalogCoverageChart';
import { Switch } from '../components/ui/switch';
import CatalogLinkQueue from '../components/admin/CatalogLinkQueue';

const PRESETS = [
  { value: '7d', label: 'Últimos 7 días', ms: 7 * 24 * 60 * 60 * 1000 },
  { value: '30d', label: 'Últimos 30 días', ms: 30 * 24 * 60 * 60 * 1000 },
  { value: '90d', label: 'Últimos 90 días (≈ trimestre)', ms: 90 * 24 * 60 * 60 * 1000 },
];

function rollingRange(ms) {
  const to = new Date();
  const from = new Date(to.getTime() - ms);
  return { from, to };
}

/** Rango [from, to) desde fechas YYYY-MM-DD (interpretadas en UTC). */
function customRangeFromInputs(fromStr, toStr) {
  if (!fromStr || !toStr) return null;
  const [fy, fm, fd] = fromStr.split('-').map(Number);
  const [ty, tm, td] = toStr.split('-').map(Number);
  if (![fy, fm, fd, ty, tm, td].every((n) => Number.isFinite(n))) return null;
  const from = new Date(Date.UTC(fy, fm - 1, fd, 0, 0, 0, 0));
  const to = new Date(Date.UTC(ty, tm - 1, td + 1, 0, 0, 0, 0));
  return from.getTime() < to.getTime() ? { from, to } : null;
}

function formatRangeLabel(from, to) {
  try {
    const opts = { dateStyle: 'short', timeStyle: 'short' };
    return `${from.toLocaleString('es-ES', opts)} — ${to.toLocaleString('es-ES', opts)}`;
  } catch {
    return '';
  }
}

function formatEsPercent(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  return `${n.toLocaleString('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;
}

const MCP_CATALOG_OUTCOME = {
  found: 'Encontrada',
  not_found: 'No encontrada',
  ambiguous: 'Ambigua',
  rate_limited: 'Límite por minuto',
  daily_limited: 'Límite diario',
};

function mcpCatalogOutcomeLabel(outcome) {
  return MCP_CATALOG_OUTCOME[outcome] || outcome || '—';
}

function catalogTopRows(data, historic, periodKey, allKey) {
  const rows = historic ? data?.[allKey] : data?.[periodKey];
  return Array.isArray(rows) ? rows : [];
}

function formatCatalogDelta(count, historic) {
  const n = Number(count) || 0;
  return historic ? String(n) : `+${n}`;
}

function CatalogAssignmentTops({ data, historic, onHistoricChange }) {
  const brands = catalogTopRows(data, historic, 'catalog_brands_period', 'catalog_brands_all');
  const refs = catalogTopRows(data, historic, 'catalog_refs_period', 'catalog_refs_all');
  const emptyLabel = historic
    ? 'Sin vehículos enlazados al catálogo.'
    : 'Sin asignaciones en este periodo.';

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {historic
            ? 'Total histórico de vehículos con enlace a catálogo, sin filtro de fechas.'
            : 'Variación del periodo: vehículos creados en el intervalo de arriba que ya tienen ficha de catálogo.'}
        </p>
        <div className="flex items-center gap-2">
          <span className="text-sm text-muted-foreground">Variación del periodo</span>
          <Switch
            id="catalog-tops-historic"
            checked={historic}
            onCheckedChange={(v) => onHistoricChange(!!v)}
          />
          <Label htmlFor="catalog-tops-historic" className="text-sm font-normal cursor-pointer">
            Total histórico
          </Label>
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader className="space-y-1 pb-3">
            <CardTitle className="text-base">Marcas en el catálogo</CardTitle>
            <CardDescription>
              Top 10 por vehículos asignados. Entre paréntesis, usuarios distintos.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {brands.length === 0 ? (
              <p className="text-sm text-muted-foreground">{emptyLabel}</p>
            ) : (
              <div className="rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Marca</TableHead>
                      <TableHead className="text-right w-[140px]">Vehículos</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {brands.map((row) => (
                      <TableRow key={row.brand_name}>
                        <TableCell>{row.brand_name}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {formatCatalogDelta(row.vehicle_count, historic)} ({Number(row.user_count) || 0})
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="space-y-1 pb-3">
            <CardTitle className="text-base">Referencias en el catálogo</CardTitle>
            <CardDescription>Top 10 por usuarios que tienen ese coche.</CardDescription>
          </CardHeader>
          <CardContent>
            {refs.length === 0 ? (
              <p className="text-sm text-muted-foreground">{emptyLabel}</p>
            ) : (
              <div className="rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Referencia</TableHead>
                      <TableHead className="text-right w-[120px]">Usuarios</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {refs.map((row) => (
                      <TableRow key={`${row.brand_name}:${row.reference}`}>
                        <TableCell>
                          <span className="font-mono">{row.reference}</span>
                          <span className="block text-xs text-muted-foreground truncate">
                            {[row.model_name, row.brand_name].filter(Boolean).join(' · ')}
                          </span>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {formatCatalogDelta(row.user_count, historic)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

const AdminPlatformDashboard = () => {
  const { user } = useAuth();
  const isAdmin = isLicenseAdminUser(user);

  const [preset, setPreset] = useState('7d');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');

  const range = useMemo(() => {
    if (preset === 'custom') {
      const r = customRangeFromInputs(customFrom, customTo);
      return r;
    }
    const p = PRESETS.find((x) => x.value === preset);
    return p ? rollingRange(p.ms) : rollingRange(PRESETS[0].ms);
  }, [preset, customFrom, customTo]);

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const [retention, setRetention] = useState(null);
  const [retentionLoading, setRetentionLoading] = useState(false);
  const [retentionError, setRetentionError] = useState(null);

  const [mcpUsage, setMcpUsage] = useState(null);
  const [mcpUsageLoading, setMcpUsageLoading] = useState(false);
  const [mcpUsageError, setMcpUsageError] = useState(null);
  const [catalogTopsHistoric, setCatalogTopsHistoric] = useState(false);

  const fetchMetrics = useCallback(async ({ silent = false } = {}) => {
    if (!range) return;
    if (!silent) setLoading(true);
    setError(null);
    try {
      const { data: res } = await api.get('/admin/platform-metrics', {
        params: {
          from: range.from.toISOString(),
          to: range.to.toISOString(),
        },
      });
      setData(res);
    } catch (err) {
      const msg = err.response?.data?.error || err.message || 'Error al cargar métricas';
      setError(msg);
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [range]);

  const fetchRetention = useCallback(async () => {
    setRetentionLoading(true);
    setRetentionError(null);
    try {
      const { data: res } = await api.get('/admin/timing-retention');
      setRetention(res);
    } catch (err) {
      const msg =
        err.response?.data?.error || err.message || 'Error al cargar retención de timings';
      setRetentionError(msg);
      setRetention(null);
    } finally {
      setRetentionLoading(false);
    }
  }, []);

  const fetchMcpUsage = useCallback(async () => {
    setMcpUsageLoading(true);
    setMcpUsageError(null);
    try {
      const { data: res } = await api.get('/admin/mcp-catalog-usage');
      setMcpUsage(res);
    } catch (err) {
      const msg = err.response?.data?.error || err.message || 'Error al cargar el uso del MCP';
      setMcpUsageError(msg);
      setMcpUsage(null);
    } finally {
      setMcpUsageLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAdmin && range) void fetchMetrics();
  }, [isAdmin, range, fetchMetrics]);

  useEffect(() => {
    if (isAdmin) void fetchRetention();
  }, [isAdmin, fetchRetention]);

  useEffect(() => {
    if (isAdmin) void fetchMcpUsage();
  }, [isAdmin, fetchMcpUsage]);

  if (!isAdmin) {
    return <Navigate to="/dashboard" replace />;
  }

  const kpis = [
    {
      key: 'users_created',
      title: 'Usuarios creados',
      value: data?.users_created ?? '—',
      hint: 'Cuentas nuevas registradas en el intervalo.',
      icon: Users,
    },
    {
      key: 'users_active',
      title: 'Usuarios activos',
      value: data?.users_active ?? '—',
      hint: 'Inicios de sesión (last_sign_in_at) en el intervalo.',
      icon: UserCheck,
    },
    {
      key: 'vehicles_in_period',
      title: 'Vehículos creados',
      value: data?.vehicles_in_period ?? '—',
      hint: 'Vehículos añadidos a la colección en el intervalo.',
      icon: Car,
    },
    {
      key: 'competitions_created',
      title: 'Competiciones creadas',
      value: data?.competitions_created ?? '—',
      hint: 'Competiciones con fecha de creación en el intervalo.',
      icon: Trophy,
    },
  ];

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <LayoutDashboard className="size-7" />
            Métricas de plataforma
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Solo administradores. Intervalo semiabierto [inicio, fin): el fin es exclusivo.
          </p>
          <p className="text-sm mt-2">
            <Link to="/admin/slot-intelligence" className="font-medium underline underline-offset-4">
              Slot Database Intelligence
            </Link>
            <span className="text-muted-foreground"> — popularidad del catálogo y precios, sobre el histórico enlazado.</span>
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            void fetchMetrics();
            void fetchRetention();
            void fetchMcpUsage();
          }}
          disabled={loading || retentionLoading || mcpUsageLoading || !range}
        >
          <RefreshCw className={loading || retentionLoading || mcpUsageLoading ? 'size-4 animate-spin' : 'size-4'} />
          Actualizar
        </Button>
      </div>

      <Card>
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between space-y-0 pb-2">
          <div className="space-y-1">
            <CardTitle className="text-base flex items-center gap-2">
              <Timer className="size-4 text-muted-foreground" aria-hidden />
              Retención timings (30d)
            </CardTitle>
            <CardDescription>
              Ventana móvil de 30 días (independiente del periodo de abajo). Misma definición que la
              rutina SQL semanal:{' '}
              <span className="font-mono">
                coalesce(timing_date::timestamptz, created_at) &gt;= now() - 30 days
              </span>
              , join timings → vehicles.
            </CardDescription>
          </div>
          {retention && (
            <Badge
              variant={
                Number(retention.timing_30d_pct) >= (retention.goal?.target_min_pct ?? 8)
                  ? 'default'
                  : 'secondary'
              }
            >
              {Number(retention.timing_30d_pct) >= (retention.goal?.target_min_pct ?? 8)
                ? 'En objetivo'
                : 'Por debajo del objetivo'}
            </Badge>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          {retentionError && (
            <Alert variant="destructive">
              <AlertDescription>{retentionError}</AlertDescription>
            </Alert>
          )}
          {retentionLoading && (
            <div className="flex items-center gap-2 text-muted-foreground">
              <Spinner className="size-5" />
              Cargando retención…
            </div>
          )}
          {retention && !retentionLoading && (
            <>
              <div>
                <div className="text-3xl font-bold tabular-nums">
                  {formatEsPercent(retention.timing_30d_pct)}
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  {retention.users_with_timing_30d} de {retention.registered_users} usuarios
                  registrados con ≥1 timing en 30 días.
                </p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  {
                    label: 'Registrados',
                    value: retention.registered_users,
                    hint: 'auth.users',
                  },
                  {
                    label: 'Con ≥1 vehículo',
                    value: retention.users_with_vehicle,
                    hint: formatEsPercent(retention.users_with_vehicle_pct),
                  },
                  {
                    label: 'Con timing alguna vez',
                    value: retention.users_with_timing_ever,
                    hint: formatEsPercent(retention.users_with_timing_ever_pct),
                  },
                  {
                    label: 'Con timing 30d',
                    value: retention.users_with_timing_30d,
                    hint: formatEsPercent(retention.timing_30d_pct),
                  },
                ].map((row) => (
                  <div key={row.label} className="rounded-md border px-3 py-2">
                    <p className="text-xs text-muted-foreground">{row.label}</p>
                    <p className="text-xl font-semibold tabular-nums">{row.value}</p>
                    <p className="text-xs text-muted-foreground">{row.hint}</p>
                  </div>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                Baseline {formatEsPercent(retention.goal?.baseline_2026_09_11_pct)} (11/09/2026) /{' '}
                {formatEsPercent(retention.goal?.baseline_2026_09_15_pct)} (15/09/2026). Objetivo ≥{' '}
                {retention.goal?.target_min_pct ?? 8}–{retention.goal?.target_max_pct ?? 10} %.
              </p>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Consultas MCP al catálogo</CardTitle>
          <CardDescription>
            Últimas 24 horas. Cada ficha pedida por un asistente queda registrada con la cuenta, la
            referencia y la marca. Máximo 10 por minuto y 100 al día.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {mcpUsageError && (
            <Alert variant="destructive">
              <AlertDescription>{mcpUsageError}</AlertDescription>
            </Alert>
          )}
          {mcpUsageLoading && !mcpUsage && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Spinner className="size-4" />
              Cargando consultas…
            </div>
          )}
          {mcpUsage && !mcpUsage.ready && (
            <p className="text-sm text-muted-foreground">
              Falta la tabla de registro. Ejecuta{' '}
              <span className="font-mono">backend/scripts/create-mcp-catalog-usage.sql</span> en
              Supabase.
            </p>
          )}
          {mcpUsage?.ready && (
            <>
              <p className="text-sm">
                <span className="text-2xl font-semibold tabular-nums">{mcpUsage.lookups_24h ?? 0}</span>
                <span className="ml-2 text-muted-foreground">consultas en 24 h</span>
              </p>
              {(mcpUsage.users || []).length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Nadie ha consultado el catálogo en las últimas 24 horas.
                </p>
              ) : (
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
                    {mcpUsage.users.map((row) => (
                      <TableRow key={row.user_id}>
                        <TableCell className="max-w-[16rem] truncate">
                          {row.email || row.user_id}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{row.lookups}</TableCell>
                        <TableCell className="text-right tabular-nums">{row.distinct_refs}</TableCell>
                        <TableCell className="max-w-[14rem] truncate">
                          {row.last_reference} · {row.last_manufacturer}
                        </TableCell>
                        <TableCell>{mcpCatalogOutcomeLabel(row.last_outcome)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Periodo</CardTitle>
          <CardDescription>
            Elige un periodo predefinido o un rango personalizado (fechas en UTC).
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end">
          <div className="space-y-2 min-w-[200px]">
            <Label htmlFor="preset-period">Periodo predefinido</Label>
            <Select
              value={preset}
              onValueChange={(v) => {
                setPreset(v);
                if (v === 'custom') {
                  const seed = rollingRange(PRESETS[0].ms);
                  setCustomFrom(seed.from.toISOString().slice(0, 10));
                  setCustomTo(seed.to.toISOString().slice(0, 10));
                }
              }}
            >
              <SelectTrigger id="preset-period">
                <SelectValue placeholder="Periodo" />
              </SelectTrigger>
              <SelectContent>
                {PRESETS.map((p) => (
                  <SelectItem key={p.value} value={p.value}>
                    {p.label}
                  </SelectItem>
                ))}
                <SelectItem value="custom">Personalizado…</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {preset === 'custom' && (
            <div className="flex flex-wrap gap-3 items-end">
              <div className="space-y-2">
                <Label htmlFor="custom-from">Desde (UTC)</Label>
                <Input
                  id="custom-from"
                  type="date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="custom-to">Hasta (UTC, día inclusive)</Label>
                <Input
                  id="custom-to"
                  type="date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                />
              </div>
            </div>
          )}
          {range && (
            <p className="text-xs text-muted-foreground sm:flex-1 sm:min-w-[240px]">
              {formatRangeLabel(range.from, range.to)}
            </p>
          )}
        </CardContent>
      </Card>

      {preset === 'custom' && !range && (
        <Alert>
          <AlertDescription>
            Indica dos fechas válidas: el día final cuenta como inclusive (internamente el fin es el día siguiente 00:00 UTC).
          </AlertDescription>
        </Alert>
      )}

      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {loading && (
        <div className="flex items-center gap-2 text-muted-foreground">
          <Spinner className="size-5" />
          Cargando…
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        {kpis.map(({ key, title, value, hint, icon: Icon }) => (
          <Card key={key}>
            <CardHeader className="flex flex-row items-start justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">{title}</CardTitle>
              <Icon className="size-4 text-muted-foreground" aria-hidden />
            </CardHeader>
            <CardContent>
              <div className="text-3xl font-bold tabular-nums">{value}</div>
              <p className="text-xs text-muted-foreground mt-2">{hint}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {data && !loading && (
        <>
          <VehicleCatalogCoverageChart
            vehiclesTotal={data.vehicles_total ?? 0}
            withCatalogItemId={data.vehicles_with_catalog_item_id ?? 0}
          />
          <CatalogAssignmentTops
            data={data}
            historic={catalogTopsHistoric}
            onHistoricChange={setCatalogTopsHistoric}
          />
        </>
      )}

      <CatalogLinkQueue onLinked={() => void fetchMetrics({ silent: true })} />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Vehículos creados por usuario</CardTitle>
          <CardDescription>
            Top 50 usuarios por número de vehículos creados en el intervalo (según fecha de creación del vehículo).
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!data?.vehicles_by_user?.length ? (
            <p className="text-sm text-muted-foreground">Sin datos en este periodo.</p>
          ) : (
            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Email</TableHead>
                    <TableHead className="text-right w-[120px]">Vehículos</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.vehicles_by_user.map((row) => (
                    <TableRow key={row.user_id}>
                      <TableCell className="font-mono text-sm">{row.email || '—'}</TableCell>
                      <TableCell className="text-right tabular-nums">{row.count}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

export default AdminPlatformDashboard;
