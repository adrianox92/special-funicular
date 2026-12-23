import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import api from '../lib/axios';
import { useAdminPagedList } from '../hooks/useAdminPagedList';
import { catalogSlugify } from '../utils/catalogSlug';
import AdminItemFilters from './AdminItemFilters';
import PageRangePagination from './PageRangePagination';
import { Alert, AlertDescription } from './ui/alert';
import { Button } from './ui/button';
import { Input } from './ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';
import { Spinner } from './ui/spinner';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from './ui/table';

/**
 * Ofertas ya cargadas de una tienda, paginadas y con filtros.
 * `version` cambia cuando se publica un precio desde fuera, para recargar.
 */
export default function AdminShopOffers({ shopId, version }) {
  const [stock, setStock] = useState('in');
  const [reference, setReference] = useState('');
  const [brandId, setBrandId] = useState('');
  const [priceDrafts, setPriceDrafts] = useState({});
  const [savingId, setSavingId] = useState(null);

  const { data, loading, error, page, setPage, reload } = useAdminPagedList(
    '/store-listings/admin/offers',
    { shop_id: shopId, stock, reference, brand_id: brandId },
    { enabled: Boolean(shopId), errorMessage: 'No se pudieron cargar las ofertas' },
  );
  const offers = data?.offers ?? [];
  const total = data?.total ?? 0;

  const seenVersion = useRef(version);
  useEffect(() => {
    if (seenVersion.current === version) return;
    seenVersion.current = version;
    reload();
  }, [version, reload]);

  const patchOffer = async (offerId, body, success) => {
    setSavingId(offerId);
    try {
      await api.patch(`/store-listings/admin/offers/${offerId}`, body);
      toast.success(success);
      if (body.price != null) setPriceDrafts((prev) => ({ ...prev, [offerId]: '' }));
      const leavesList = body.in_stock != null && stock !== 'all';
      if (leavesList && offers.length === 1 && page > 1) setPage(page - 1);
      else reload();
    } catch (err) {
      toast.error(err.response?.data?.error || 'No se pudo actualizar el anuncio');
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <p className="text-sm font-medium">
          Ya cargadas
          {data ? (
            <span className="ml-2 font-normal text-muted-foreground tabular-nums">
              {total.toLocaleString('es-ES')} {total === 1 ? 'oferta' : 'ofertas'}
            </span>
          ) : null}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <AdminItemFilters
            idPrefix="shop-offers"
            brandId={brandId}
            onReferenceChange={setReference}
            onBrandChange={setBrandId}
          />
          <Select value={stock} onValueChange={setStock}>
            <SelectTrigger className="w-full sm:w-36" aria-label="Filtrar por stock">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="in">En stock</SelectItem>
              <SelectItem value="out">Sin stock</SelectItem>
              <SelectItem value="all">Todas</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : !data && loading ? (
        <div className="flex justify-center py-6">
          <Spinner className="size-5" />
        </div>
      ) : offers.length === 0 ? (
        <p className="text-sm text-muted-foreground">No hay ofertas con estos filtros.</p>
      ) : (
        <div className="overflow-x-auto" aria-busy={loading}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Referencia</TableHead>
                <TableHead>Marca</TableHead>
                <TableHead>Modelo</TableHead>
                <TableHead className="text-right">Precio</TableHead>
                <TableHead>Enlace</TableHead>
                <TableHead className="text-right">Acciones</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {offers.map((offer) => (
                <TableRow key={offer.id}>
                  <TableCell className="font-mono text-xs">
                    <Link
                      to={`/catalogo/${offer.catalog_item_id}/${catalogSlugify(offer.model_name || offer.reference)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary hover:underline"
                    >
                      {offer.reference}
                    </Link>
                  </TableCell>
                  <TableCell className="text-sm">{offer.manufacturer || '—'}</TableCell>
                  <TableCell className="text-sm max-w-[16rem] truncate">{offer.model_name || '—'}</TableCell>
                  <TableCell className="text-right tabular-nums text-sm">
                    {offer.previous_price != null && Number(offer.previous_price) > Number(offer.price) && (
                      <span className="mr-1 text-muted-foreground line-through">
                        {Number(offer.previous_price).toFixed(2)}
                      </span>
                    )}
                    {offer.price != null ? `${Number(offer.price).toFixed(2)} ${offer.currency || 'EUR'}` : '—'}
                  </TableCell>
                  <TableCell>
                    <a
                      href={offer.product_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-primary hover:underline"
                    >
                      Tienda
                    </a>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center justify-end gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant={offer.in_stock ? 'outline' : 'default'}
                        disabled={savingId === offer.id}
                        onClick={() => patchOffer(
                          offer.id,
                          { in_stock: !offer.in_stock },
                          offer.in_stock ? 'Anuncio desactivado' : 'Anuncio reactivado',
                        )}
                      >
                        {offer.in_stock ? 'Desactivar' : 'Reactivar'}
                      </Button>
                      <Input
                        inputMode="decimal"
                        value={priceDrafts[offer.id] ?? ''}
                        onChange={(e) => setPriceDrafts((prev) => ({ ...prev, [offer.id]: e.target.value }))}
                        placeholder="53,90"
                        aria-label={`Nuevo precio de ${offer.reference}`}
                        className="h-8 w-24"
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={savingId === offer.id || !(priceDrafts[offer.id] || '').trim()}
                        onClick={() => patchOffer(offer.id, { price: priceDrafts[offer.id] }, 'Precio actualizado')}
                      >
                        Precio
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <PageRangePagination
        page={page}
        totalPages={data?.total_pages ?? 1}
        onPageChange={setPage}
        disabled={loading}
      />
    </div>
  );
}
