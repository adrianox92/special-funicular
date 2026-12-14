import React, { useCallback, useEffect, useState } from 'react';
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { toast } from 'sonner';
import api from '../lib/axios';
import { Alert, AlertDescription } from './ui/alert';
import { Button } from './ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';
import { Input } from './ui/input';
import { Label } from './ui/label';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from './ui/sheet';
import { Spinner } from './ui/spinner';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from './ui/table';

function formatInt(value) {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  return Number(value).toLocaleString('es-ES');
}

function formatRatio(ratio) {
  if (ratio == null || !Number.isFinite(ratio)) return 'n/d';
  return `${(ratio * 100).toLocaleString('es-ES', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })} %`;
}

function formatSignedInt(value, status) {
  if (status === 'noHistory') return 'sin histórico';
  if (value == null || !Number.isFinite(Number(value))) return 'n/d';
  const n = Number(value);
  const sign = n > 0 ? '+' : '';
  return `${sign}${n.toLocaleString('es-ES')}`;
}

function formatPp(value, status) {
  if (status === 'noHistory') return 'sin histórico';
  if (value == null || !Number.isFinite(value)) return 'n/d';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toLocaleString('es-ES', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })} pp`;
}

function formatRel(value, status) {
  if (status === 'noHistory') return 'sin histórico';
  if (value == null || !Number.isFinite(value)) return 'n/d';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toLocaleString('es-ES', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })} %`;
}

function deltaClass(value) {
  if (value == null || !Number.isFinite(Number(value)) || Number(value) === 0) {
    return 'text-muted-foreground';
  }
  return Number(value) > 0
    ? 'text-green-600 dark:text-green-400'
    : 'text-red-600 dark:text-red-400';
}

function statusLabel(status, days) {
  if (status === 'partial') return `parcial · ${days ?? 0} días`;
  if (status === 'approx') return 'aproximada';
  if (status === 'noHistory') return 'sin histórico';
  if (status === 'new') return 'nueva';
  return '';
}

function formatCapturedAt(value) {
  if (!value) return 'sin captura';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'sin captura';
  return date.toLocaleString('es-ES', { timeZone: 'Europe/Madrid' });
}

function Sparkline({ points, color }) {
  if (!points || points.length < 2) return <span className="text-muted-foreground">—</span>;
  return (
    <LineChart width={112} height={36} data={points}>
      <Line type="monotone" dataKey="value" stroke={color} strokeWidth={1.5} dot={false} isAnimationActive={false} />
    </LineChart>
  );
}

function SortHeader({ label, sortKey, sort, dir, onSort, className = '' }) {
  const active = sort === sortKey;
  return (
    <TableHead className={className} aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button
        type="button"
        className="inline-flex items-center gap-1 font-medium hover:text-foreground"
        onClick={() => onSort(sortKey)}
      >
        {label}
        {active ? (dir === 'asc' ? ' ↑' : ' ↓') : ''}
      </button>
    </TableHead>
  );
}

function MetricCard({ title, primary, secondary, delta, deltaClassName, extra, spark, sparkColor }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-1">
        <p className="text-2xl font-bold tabular-nums">{primary}</p>
        {secondary ? <p className="text-sm text-muted-foreground tabular-nums">{secondary}</p> : null}
        <p className={`text-sm tabular-nums ${deltaClassName}`}>{delta}</p>
        {extra ? <p className="text-xs text-muted-foreground">{extra}</p> : null}
        <Sparkline points={spark} color={sparkColor} />
      </CardContent>
    </Card>
  );
}

export default function AdminCatalogSpecCoverage() {
  const [period, setPeriod] = useState(30);
  const [minCardsInput, setMinCardsInput] = useState('20');
  const [minCards, setMinCards] = useState(20);
  const [view, setView] = useState('brands');
  const [sort, setSort] = useState('coverage');
  const [dir, setDir] = useState('desc');
  const [summary, setSummary] = useState(null);
  const [table, setTable] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [capturing, setCapturing] = useState(false);
  const [detail, setDetail] = useState(null);
  const [series, setSeries] = useState(null);
  const [detailFields, setDetailFields] = useState(null);
  const [detailError, setDetailError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const summaryRes = await api.get('/admin/catalog-spec-coverage/summary', { params: { period } });
      const tableUrl = view === 'brands'
        ? '/admin/catalog-spec-coverage/brands'
        : '/admin/catalog-spec-coverage/fields';
      const params = view === 'brands'
        ? { period, minCards, sort, dir }
        : { period, sort, dir };
      const tableRes = await api.get(tableUrl, { params });
      setSummary(summaryRes.data);
      setTable(tableRes.data);
    } catch (e) {
      setError(e.response?.data?.error || e.message || 'Error al cargar la cobertura');
    } finally {
      setLoading(false);
    }
  }, [period, minCards, view, sort, dir]);

  useEffect(() => {
    load();
  }, [load]);

  const changeView = (next) => {
    setView(next);
    setSort('coverage');
    setDir('desc');
  };

  const onSort = (key) => {
    if (sort === key) {
      setDir((current) => (current === 'asc' ? 'desc' : 'asc'));
      return;
    }
    setSort(key);
    setDir(key === 'brandName' || key === 'label' || key === 'group' ? 'asc' : 'desc');
  };

  const commitMinCards = () => {
    const n = Number(minCardsInput);
    if (Number.isInteger(n) && n >= 0) {
      setMinCards(n);
      return;
    }
    setMinCardsInput(String(minCards));
  };

  const captureNow = async () => {
    setCapturing(true);
    try {
      const res = await api.post('/admin/catalog-spec-coverage/snapshot');
      toast.success(`Snapshot guardado (${formatInt(res.data?.rows)} filas).`);
      await load();
    } catch (e) {
      toast.error(e.response?.data?.error || e.message || 'No se pudo capturar');
    } finally {
      setCapturing(false);
    }
  };

  const openBrand = async (row) => {
    setDetail({ type: 'brand', id: row.brandId, name: row.brandName || 'Marca' });
    setSeries(null);
    setDetailFields(null);
    setDetailError('');
    try {
      const [fieldsRes, seriesRes] = await Promise.all([
        api.get('/admin/catalog-spec-coverage/fields', {
          params: { period, brandId: row.brandId, sort: 'coverage', dir: 'desc' },
        }),
        api.get('/admin/catalog-spec-coverage/series', {
          params: { field: 'key_avg', brandId: row.brandId, days: 90 },
        }),
      ]);
      setDetailFields(fieldsRes.data);
      setSeries(seriesRes.data);
    } catch (e) {
      setDetailError(e.response?.data?.error || e.message || 'Error al abrir la marca');
    }
  };

  const openField = async (row) => {
    setDetail({ type: 'field', id: row.key, name: row.label });
    setSeries(null);
    setDetailFields(null);
    setDetailError('');
    try {
      const seriesRes = await api.get('/admin/catalog-spec-coverage/series', {
        params: { field: row.key, days: 90 },
      });
      setSeries(seriesRes.data);
    } catch (e) {
      setDetailError(e.response?.data?.error || e.message || 'Error al abrir el campo');
    }
  };

  const global = summary?.global;
  const baselineNote = statusLabel(summary?.baseline?.status, summary?.baseline?.daysAvailable);
  const chartData = (series?.points || []).map((point) => ({
    ...point,
    pct: point.coverage == null ? null : point.coverage * 100,
  }));

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h2 className="text-lg font-semibold">Cobertura técnica</h2>
          <p className="text-sm text-muted-foreground">
            Último snapshot: {formatCapturedAt(summary?.capturedAt)}
            {summary?.asOf ? ` · día ${summary.asOf}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="flex rounded-md border p-0.5" role="group" aria-label="Periodo">
            {[7, 30, 90].map((value) => (
              <Button
                key={value}
                type="button"
                size="sm"
                variant={period === value ? 'default' : 'ghost'}
                onClick={() => setPeriod(value)}
              >
                {value} días
              </Button>
            ))}
          </div>
          {view === 'brands' ? (
            <div className="space-y-1">
              <Label htmlFor="coverage-min-cards" className="text-xs text-muted-foreground">
                Mínimo de fichas
              </Label>
              <Input
                id="coverage-min-cards"
                className="h-9 w-24"
                inputMode="numeric"
                value={minCardsInput}
                onChange={(event) => setMinCardsInput(event.target.value)}
                onBlur={commitMinCards}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') commitMinCards();
                }}
              />
            </div>
          ) : null}
          <Button type="button" variant="outline" onClick={captureNow} disabled={capturing}>
            {capturing ? 'Capturando…' : 'Capturar ahora'}
          </Button>
        </div>
      </div>

      {summary?.stale && summary?.asOf ? (
        <Alert>
          <AlertDescription>
            El último snapshot tiene más de 36 horas. La variación puede estar desactualizada.
          </AlertDescription>
        </Alert>
      ) : null}
      {baselineNote ? (
        <p className="text-sm text-muted-foreground">Variación {baselineNote}.</p>
      ) : null}
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      {loading && !summary ? (
        <Spinner className="mx-auto" />
      ) : summary && !summary.asOf ? (
        <Alert>
          <AlertDescription>
            Todavía no hay snapshots. Pulsa Capturar ahora para guardar el primer día. Las comparaciones de 7, 30 y 90 días llegarán cuando exista ese histórico.
          </AlertDescription>
        </Alert>
      ) : global ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard
            title="Fichas con al menos 1 clave"
            primary={formatInt(global.keyAny.filled)}
            secondary={formatRatio(global.keyAny.coverage)}
            delta={`${formatSignedInt(global.keyAny.deltaFilled, global.keyAny.status)} · ${formatPp(global.keyAny.deltaPp, global.keyAny.status)} · ${formatRel(global.keyAny.deltaRelPct, global.keyAny.status)}`}
            deltaClassName={deltaClass(global.keyAny.deltaFilled)}
            extra={statusLabel(global.keyAny.status, global.keyAny.daysAvailable)}
            spark={(global.keyAny.spark || []).map((point) => ({ ...point, value: point.value }))}
            sparkColor="#16a34a"
          />
          <MetricCard
            title="Fichas con los 5 claves"
            primary={formatInt(global.keyAll.filled)}
            secondary={formatRatio(global.keyAll.coverage)}
            delta={`${formatSignedInt(global.keyAll.deltaFilled, global.keyAll.status)} · ${formatPp(global.keyAll.deltaPp, global.keyAll.status)} · ${formatRel(global.keyAll.deltaRelPct, global.keyAll.status)}`}
            deltaClassName={deltaClass(global.keyAll.deltaFilled)}
            extra={statusLabel(global.keyAll.status, global.keyAll.daysAvailable)}
            spark={global.keyAll.spark}
            sparkColor="#16a34a"
          />
          <MetricCard
            title="Cobertura media de 5 campos"
            primary={formatRatio(global.keyAvg.coverage)}
            delta={`${formatSignedInt(global.keyAvg.deltaFilled, global.keyAvg.status)} · ${formatPp(global.keyAvg.deltaPp, global.keyAvg.status)} · ${formatRel(global.keyAvg.deltaRelPct, global.keyAvg.status)}`}
            deltaClassName={deltaClass(global.keyAvg.deltaPp)}
            extra={statusLabel(global.keyAvg.status, global.keyAvg.daysAvailable)}
            spark={global.keyAvg.spark}
            sparkColor="#2563eb"
          />
          <MetricCard
            title="Fichas del catálogo"
            primary={formatInt(global.cards.value)}
            delta={formatSignedInt(global.cards.delta, global.cards.status)}
            deltaClassName={deltaClass(global.cards.delta)}
            extra={statusLabel(global.cards.status, global.cards.daysAvailable)}
            spark={global.cards.spark}
            sparkColor="#525252"
          />
        </div>
      ) : null}

      <div className="flex rounded-md border p-0.5 w-fit" role="group" aria-label="Vista">
        <Button type="button" size="sm" variant={view === 'brands' ? 'default' : 'ghost'} onClick={() => changeView('brands')}>
          Por marca
        </Button>
        <Button type="button" size="sm" variant={view === 'fields' ? 'default' : 'ghost'} onClick={() => changeView('fields')}>
          Por campo
        </Button>
      </div>

      {loading && summary ? <Spinner className="mx-auto" /> : null}

      {table?.rows ? (
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              {view === 'brands' ? (
                <TableRow>
                  <SortHeader className="sticky left-0 z-10 bg-background" label="Marca" sortKey="brandName" sort={sort} dir={dir} onSort={onSort} />
                  <SortHeader label="Fichas" sortKey="cards" sort={sort} dir={dir} onSort={onSort} />
                  <SortHeader label="Cobertura 5 campos" sortKey="coverage" sort={sort} dir={dir} onSort={onSort} />
                  <SortHeader label="Δ fichas rellenas" sortKey="deltaFilled" sort={sort} dir={dir} onSort={onSort} />
                  <SortHeader label="Δ pp" sortKey="deltaPp" sort={sort} dir={dir} onSort={onSort} />
                  <SortHeader label="Δ % relativo" sortKey="deltaRelPct" sort={sort} dir={dir} onSort={onSort} />
                  <SortHeader label="Con los 5" sortKey="keyAll" sort={sort} dir={dir} onSort={onSort} />
                  <TableHead>Tendencia</TableHead>
                </TableRow>
              ) : (
                <TableRow>
                  <SortHeader className="sticky left-0 z-10 bg-background" label="Campo" sortKey="label" sort={sort} dir={dir} onSort={onSort} />
                  <SortHeader label="Grupo" sortKey="group" sort={sort} dir={dir} onSort={onSort} />
                  <SortHeader label="Rellenas" sortKey="filled" sort={sort} dir={dir} onSort={onSort} />
                  <SortHeader label="Cobertura" sortKey="coverage" sort={sort} dir={dir} onSort={onSort} />
                  <SortHeader label="Δ rellenas" sortKey="deltaFilled" sort={sort} dir={dir} onSort={onSort} />
                  <SortHeader label="Δ pp" sortKey="deltaPp" sort={sort} dir={dir} onSort={onSort} />
                  <SortHeader label="Δ % relativo" sortKey="deltaRelPct" sort={sort} dir={dir} onSort={onSort} />
                  <TableHead>Tendencia</TableHead>
                </TableRow>
              )}
            </TableHeader>
            <TableBody>
              {table.rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="text-muted-foreground">
                    No hay filas para este filtro.
                  </TableCell>
                </TableRow>
              ) : null}
              {view === 'brands'
                ? table.rows.map((row) => (
                  <TableRow key={row.brandId}>
                    <TableCell className="sticky left-0 z-10 bg-background font-medium">
                      <button type="button" className="text-left underline-offset-2 hover:underline" onClick={() => openBrand(row)}>
                        {row.brandName || 'Sin nombre'}
                      </button>
                      {statusLabel(row.status, row.daysAvailable) ? (
                        <span className="ml-2 text-xs text-muted-foreground">{statusLabel(row.status, row.daysAvailable)}</span>
                      ) : null}
                    </TableCell>
                    <TableCell className="tabular-nums">{formatInt(row.cards)}</TableCell>
                    <TableCell className="tabular-nums">{formatRatio(row.coverage)}</TableCell>
                    <TableCell className={`tabular-nums ${deltaClass(row.deltaFilled)}`}>{formatSignedInt(row.deltaFilled, row.status)}</TableCell>
                    <TableCell className={`tabular-nums ${deltaClass(row.deltaPp)}`}>{formatPp(row.deltaPp, row.status)}</TableCell>
                    <TableCell className={`tabular-nums ${deltaClass(row.deltaRelPct)}`}>{formatRel(row.deltaRelPct, row.status)}</TableCell>
                    <TableCell className="tabular-nums">{formatInt(row.keyAll)}</TableCell>
                    <TableCell><Sparkline points={row.spark} color="#2563eb" /></TableCell>
                  </TableRow>
                ))
                : table.rows.map((row) => (
                  <TableRow key={row.key}>
                    <TableCell className="sticky left-0 z-10 bg-background font-medium">
                      <button type="button" className="text-left underline-offset-2 hover:underline" onClick={() => openField(row)}>
                        {row.label}{row.isKey ? ' (clave)' : ''}
                      </button>
                      {statusLabel(row.status, row.daysAvailable) ? (
                        <span className="ml-2 text-xs text-muted-foreground">{statusLabel(row.status, row.daysAvailable)}</span>
                      ) : null}
                    </TableCell>
                    <TableCell>{row.group}</TableCell>
                    <TableCell className="tabular-nums">{formatInt(row.filled)}</TableCell>
                    <TableCell className="tabular-nums">{formatRatio(row.coverage)}</TableCell>
                    <TableCell className={`tabular-nums ${deltaClass(row.deltaFilled)}`}>{formatSignedInt(row.deltaFilled, row.status)}</TableCell>
                    <TableCell className={`tabular-nums ${deltaClass(row.deltaPp)}`}>{formatPp(row.deltaPp, row.status)}</TableCell>
                    <TableCell className={`tabular-nums ${deltaClass(row.deltaRelPct)}`}>{formatRel(row.deltaRelPct, row.status)}</TableCell>
                    <TableCell><Sparkline points={row.spark} color="#2563eb" /></TableCell>
                  </TableRow>
                ))}
            </TableBody>
          </Table>
        </div>
      ) : null}

      <Sheet open={Boolean(detail)} onOpenChange={(open) => { if (!open) setDetail(null); }}>
        <SheetContent className="w-full sm:max-w-2xl">
          <SheetHeader>
            <SheetTitle>{detail?.name}</SheetTitle>
            <SheetDescription>
              {detail?.type === 'brand'
                ? 'Cobertura media de los 5 campos clave en los últimos 90 días, y el detalle por campo.'
                : 'Cobertura global del campo en los últimos 90 días y las marcas que más han sumado fichas rellenas.'}
            </SheetDescription>
          </SheetHeader>
          {detailError ? (
            <Alert variant="destructive" className="mt-4">
              <AlertDescription>{detailError}</AlertDescription>
            </Alert>
          ) : null}
          {detail && !series && !detailError ? <Spinner className="mx-auto mt-6" /> : null}
          {series ? (
            <div className="mt-4 h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData}>
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} minTickGap={24} />
                  <YAxis tick={{ fontSize: 11 }} unit="%" domain={[0, 'auto']} />
                  <Tooltip formatter={(value) => [`${Number(value).toLocaleString('es-ES', { maximumFractionDigits: 1 })} %`, 'Cobertura']} />
                  <Line type="monotone" dataKey="pct" stroke="#2563eb" strokeWidth={2} dot={false} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : null}
          {detail?.type === 'field' && series?.topBrands?.length ? (
            <div className="mt-4 space-y-2">
              <h3 className="text-sm font-medium">Marcas que más han contribuido</h3>
              <ul className="space-y-1 text-sm">
                {series.topBrands.map((brand) => (
                  <li key={brand.brandId} className="flex justify-between gap-3">
                    <span>{brand.brandName || 'Sin nombre'}</span>
                    <span className={deltaClass(brand.deltaFilled)}>{formatSignedInt(brand.deltaFilled)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {detail?.type === 'brand' && detailFields?.rows ? (
            <div className="mt-4 overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Campo</TableHead>
                    <TableHead>Cobertura</TableHead>
                    <TableHead>Δ rellenas</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {detailFields.rows.map((row) => (
                    <TableRow key={row.key}>
                      <TableCell>{row.label}</TableCell>
                      <TableCell className="tabular-nums">{formatRatio(row.coverage)}</TableCell>
                      <TableCell className={`tabular-nums ${deltaClass(row.deltaFilled)}`}>
                        {formatSignedInt(row.deltaFilled, row.status)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}
