import React, { useCallback, useEffect, useState } from 'react';
import api from '../lib/axios';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Alert, AlertDescription } from './ui/alert';
import { Spinner } from './ui/spinner';
import { Badge } from './ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from './ui/table';

const FORMAT_LABEL = {
  EAN_13: 'EAN-13',
  EAN_8: 'EAN-8',
  UPC_A: 'UPC-A',
};

function formatWhen(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' });
}

function externalLinks(code) {
  const q = encodeURIComponent(code);
  return {
    google: `https://www.google.com/search?q=${q}`,
    union: `https://www.slotcar-union.com/en/search?controller=search&s=${q}`,
  };
}

export default function AdminBarcodeMisses({ onCreateWithEan, refreshKey = 0 }) {
  const [status, setStatus] = useState('pending');
  const [sort, setSort] = useState('users');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [busyEan, setBusyEan] = useState(null);
  const [assignFor, setAssignFor] = useState(null);
  const [assignQuery, setAssignQuery] = useState('');
  const [assignResults, setAssignResults] = useState([]);
  const [assignLoading, setAssignLoading] = useState(false);
  const [notes, setNotes] = useState({});

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.get('/catalog/admin/barcode-misses', { params: { status, sort } });
      setRows(data.items || []);
    } catch (e) {
      setError(e.response?.data?.error || e.message || 'No se pudo cargar la cola');
    } finally {
      setLoading(false);
    }
  }, [status, sort]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const searchAssign = async (event) => {
    event.preventDefault();
    const q = assignQuery.trim();
    if (!q) return;
    setAssignLoading(true);
    try {
      const { data } = await api.get('/catalog/search', { params: { q } });
      setAssignResults(data.items || []);
    } catch (e) {
      setError(e.response?.data?.error || e.message || 'No se pudo buscar');
    } finally {
      setAssignLoading(false);
    }
  };

  const linkTo = async (normalizedEan, catalogItemId) => {
    setBusyEan(normalizedEan);
    setError(null);
    try {
      await api.post(`/catalog/admin/barcode-misses/${encodeURIComponent(normalizedEan)}/link`, {
        catalog_item_id: catalogItemId,
      });
      setAssignFor(null);
      setAssignResults([]);
      await load();
    } catch (e) {
      setError(e.response?.data?.error || e.message || 'No se pudo asignar el EAN');
    } finally {
      setBusyEan(null);
    }
  };

  const ignore = async (normalizedEan) => {
    setBusyEan(normalizedEan);
    setError(null);
    try {
      await api.post(`/catalog/admin/barcode-misses/${encodeURIComponent(normalizedEan)}/ignore`, {
        note: notes[normalizedEan] || '',
      });
      await load();
    } catch (e) {
      setError(e.response?.data?.error || e.message || 'No se pudo ignorar');
    } finally {
      setBusyEan(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Códigos sin ficha</h2>
          <p className="text-sm text-muted-foreground">
            Códigos válidos que los usuarios escanearon o escribieron y no encontraron ficha.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <label className="text-sm">
            <span className="mr-2 text-muted-foreground">Estado</span>
            <select
              className="h-9 rounded-md border bg-background px-2"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="pending">Pendientes</option>
              <option value="linked_existing">Asignados</option>
              <option value="created_new">Ficha nueva</option>
              <option value="ignored">Ignorados</option>
            </select>
          </label>
          <label className="text-sm">
            <span className="mr-2 text-muted-foreground">Orden</span>
            <select
              className="h-9 rounded-md border bg-background px-2"
              value={sort}
              onChange={(e) => setSort(e.target.value)}
            >
              <option value="users">Usuarios</option>
              <option value="scans">Escaneos</option>
              <option value="recent">Más recientes</option>
            </select>
          </label>
        </div>
      </div>

      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      {loading ? <Spinner className="mx-auto" /> : null}
      {!loading && rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No hay códigos en este estado.</p>
      ) : null}

      {!loading && rows.length > 0 ? (
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Código</TableHead>
                <TableHead>Formato</TableHead>
                <TableHead>Usuarios</TableHead>
                <TableHead>Escaneos</TableHead>
                <TableHead>Origen</TableHead>
                <TableHead>Primera vez</TableHead>
                <TableHead>Última vez</TableHead>
                <TableHead>Acciones</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => {
                const code = row.display_ean || row.normalized_ean;
                const links = externalLinks(code);
                const busy = busyEan === row.normalized_ean;
                return (
                  <TableRow key={row.normalized_ean}>
                    <TableCell className="font-medium">
                      {code}
                      {row.alias_match ? (
                        <Badge variant="outline" className="ml-2">Ya está en un alias</Badge>
                      ) : null}
                    </TableCell>
                    <TableCell>{FORMAT_LABEL[row.format] || row.format}</TableCell>
                    <TableCell>{row.distinct_users}</TableCell>
                    <TableCell>{row.scan_count}</TableCell>
                    <TableCell>{row.dominant_source || '—'}</TableCell>
                    <TableCell>{formatWhen(row.first_seen_at)}</TableCell>
                    <TableCell>{formatWhen(row.last_seen_at)}</TableCell>
                    <TableCell className="space-y-2 min-w-56">
                      {row.status === 'pending' ? (
                        <>
                          <div className="flex flex-wrap gap-2">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              onClick={() => {
                                setAssignFor(row.normalized_ean);
                                setAssignQuery('');
                                setAssignResults([]);
                              }}
                            >
                              Asignar
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              onClick={() => onCreateWithEan?.(code, row.normalized_ean)}
                            >
                              Crear ficha
                            </Button>
                            <a className="text-sm underline" href={links.google} target="_blank" rel="noreferrer">
                              Google
                            </a>
                            <a className="text-sm underline" href={links.union} target="_blank" rel="noreferrer">
                              Slot Car Union
                            </a>
                          </div>
                          {assignFor === row.normalized_ean ? (
                            <form onSubmit={searchAssign} className="space-y-2">
                              <div className="flex gap-2">
                                <Input
                                  value={assignQuery}
                                  onChange={(e) => setAssignQuery(e.target.value)}
                                  placeholder="Referencia o nombre"
                                />
                                <Button type="submit" size="sm" disabled={assignLoading}>
                                  Buscar
                                </Button>
                              </div>
                              <ul className="max-h-40 overflow-auto rounded-md border divide-y">
                                {assignResults.map((item) => (
                                  <li key={item.id} className="flex items-center justify-between gap-2 p-2 text-sm">
                                    <span>
                                      <span className="font-medium">{item.reference}</span>
                                      {' — '}
                                      {item.manufacturer} {item.model_name}
                                    </span>
                                    <Button
                                      type="button"
                                      size="sm"
                                      disabled={busy}
                                      onClick={() => linkTo(row.normalized_ean, item.id)}
                                    >
                                      Usar
                                    </Button>
                                  </li>
                                ))}
                              </ul>
                            </form>
                          ) : null}
                          <div className="flex gap-2">
                            <Input
                              value={notes[row.normalized_ean] || ''}
                              onChange={(e) => setNotes((prev) => ({ ...prev, [row.normalized_ean]: e.target.value }))}
                              placeholder="Nota al ignorar (opcional)"
                            />
                            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => ignore(row.normalized_ean)}>
                              Ignorar
                            </Button>
                          </div>
                        </>
                      ) : (
                        <span className="text-sm text-muted-foreground">{row.resolution_note || row.status}</span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      ) : null}
    </div>
  );
}
