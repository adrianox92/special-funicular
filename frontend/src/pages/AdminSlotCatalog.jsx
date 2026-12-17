import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { toast } from 'sonner';
import { Link, Navigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import api from '../lib/axios';
import { supabase } from '../lib/supabase';
import { isLicenseAdminUser } from '../lib/licenseAdmin';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Alert, AlertDescription } from '../components/ui/alert';
import { Spinner } from '../components/ui/spinner';
import PageRangePagination from '../components/PageRangePagination';
import { Badge } from '../components/ui/badge';
import { Tabs, TabsContent } from '../components/ui/tabs';
import { ResponsiveTabsNav } from '../components/ui/responsive-tabs-nav';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../components/ui/alert-dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Database, ExternalLink, LayoutDashboard, Upload, GitPullRequest, PlusCircle, Tag, Store, MousePointerClick, Activity, Barcode } from 'lucide-react';
import AdminCatalogSpecCoverage from '../components/AdminCatalogSpecCoverage';
import { catalogSlugify } from '../utils/catalogSlug';
import CatalogBrandSelect from '../components/CatalogBrandSelect';
import CatalogTractionSelect from '../components/CatalogTractionSelect';
import CatalogListingInlineCells, { catalogInlineFieldEquals } from '../components/CatalogListingInlineCells';
import { Switch } from '../components/ui/switch';
import { VEHICLE_TYPES } from '../data/vehicleTypes';
import { MOTOR_POSITION_OPTIONS, labelMotorPosition } from '../data/motorPosition';
import { cachedStorageImageUrl } from '../utils/cachedStorageImageUrl';
import CatalogListingImage from '../components/CatalogListingImage';
import CatalogTechSpecsFields from '../components/CatalogTechSpecsFields';
import CatalogAliasesFields from '../components/CatalogAliasesFields';
import AdminBarcodeMisses from '../components/AdminBarcodeMisses';
import {
  appendTechSpecsToFormData,
  emptyTechSpecForm,
  techSpecFormFromRow,
  validateTechSpecForm,
} from '../data/catalogTechSpecs';
import { aliasesFormFromItem, aliasesPayloadFromForm } from '../data/catalogAliases';
import { CATALOG_IMAGE_ACCEPT } from '../constants/catalogImageAccept';

const emptyItem = {
  reference: '',
  ean: '',
  aliases: [],
  manufacturer_id: '',
  model_name: '',
  vehicle_type: '',
  traction: '',
  motor_position: '',
  commercial_release_year: '',
  dorsal: '',
  limited_edition: false,
  limited_edition_total: '',
  real_race_results_url: '',
  real_race_photos_url: '',
  discontinued: false,
  upcoming_release: false,
  ...emptyTechSpecForm(),
};

/** Parámetro `missing` en GET /catalog/items (huecos alineados con el dashboard). */
const CATALOG_ITEMS_MISSING = {
  withoutImage: 'image',
  withoutVehicleType: 'vehicle_type',
  withoutTraction: 'traction',
  withoutMotor: 'motor',
  withoutYear: 'year',
  withoutDorsal: 'dorsal',
};

const CATALOG_MISSING_FILTER_LABELS = {
  '': 'Sin filtrar por huecos',
  weighted: 'Falta algún dato ponderado',
  image: 'Solo sin imagen',
  vehicle_type: 'Solo sin tipo',
  traction: 'Solo sin tracción',
  motor: 'Solo sin motor',
  year: 'Solo sin año de comercialización',
  dorsal: 'Solo sin dorsal',
};

function BrandWeightedCompletenessCell({ brand, onOpenIncomplete }) {
  const items = Number.isFinite(brand.catalog_items_count) ? brand.catalog_items_count : 0;
  const pct = Number.isFinite(brand.weighted_completeness_percent)
    ? brand.weighted_completeness_percent
    : 0;
  const incomplete = Number.isFinite(brand.incomplete_count) ? brand.incomplete_count : 0;
  if (items === 0) {
    return <span className="text-muted-foreground">—</span>;
  }
  const label = `${pct}%`;
  return (
    <Button
      type="button"
      variant="link"
      size="sm"
      className="h-auto px-0 py-0 tabular-nums"
      title={
        incomplete > 0
          ? `${incomplete} ítem${incomplete === 1 ? '' : 's'} con algún dato ponderado pendiente`
          : 'Todos los ítems tienen los 6 campos ponderados'
      }
      aria-label={`Ver ítems incompletos de ${brand.name}: ${label}`}
      onClick={() => onOpenIncomplete(brand)}
    >
      {label}
    </Button>
  );
}

const apiBase = process.env.REACT_APP_API_URL || 'http://localhost:5001/api';

/**
 * POST /catalog/import (NDJSON). onProgress(current, total) tras cada fila procesada.
 */
async function runCatalogImportStream(file, duplicateMode, onProgress) {
  const url = `${apiBase}/catalog/import?duplicateMode=${encodeURIComponent(duplicateMode)}`;

  const fetchOnce = (token) => {
    const fd = new FormData();
    fd.append('file', file);
    return fetch(url, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: fd,
    });
  };

  let { data: { session } } = await supabase.auth.getSession();
  let response = await fetchOnce(session?.access_token);
  if (response.status === 401) {
    await supabase.auth.refreshSession();
    ({ data: { session } } = await supabase.auth.getSession());
    response = await fetchOnce(session?.access_token);
  }

  if (!response.ok) {
    const ct = response.headers.get('content-type') || '';
    if (ct.includes('application/json')) {
      const j = await response.json().catch(() => ({}));
      throw new Error(j.error || `Error ${response.status}`);
    }
    const text = await response.text();
    throw new Error(text || `Error ${response.status}`);
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error('El navegador no permite leer el progreso de la importación.');
  }

  const decoder = new TextDecoder();
  let buffer = '';
  let completePayload = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      const t = line.trim();
      if (!t) continue;
      let msg;
      try {
        msg = JSON.parse(t);
      } catch {
        continue;
      }
      if (msg.type === 'progress' && onProgress) {
        onProgress(msg.current ?? 0, msg.total ?? 0);
      }
      if (msg.type === 'complete') {
        const { type, ...rest } = msg;
        void type;
        completePayload = rest;
      }
      if (msg.type === 'error') {
        throw new Error(msg.message || 'Error en la importación');
      }
    }
  }
  const tail = buffer.trim();
  if (tail) {
    try {
      const msg = JSON.parse(tail);
      if (msg.type === 'complete') {
        const { type, ...rest } = msg;
        void type;
        completePayload = rest;
      }
      if (msg.type === 'error') throw new Error(msg.message || 'Error en la importación');
    } catch (e) {
      if (e instanceof SyntaxError) {
        /* línea incompleta al cortar el stream */
      } else {
        throw e;
      }
    }
  }

  if (!completePayload) {
    throw new Error('Respuesta de importación incompleta.');
  }
  return completePayload;
}

function formatCatalogDiffValue(field, value) {
  if (value == null || value === '' || value === '—') return '—';
  if (field === 'motor_position') return labelMotorPosition(value) || String(value);
  return String(value);
}

function selectionMapFromDiffs(diffs, value = true) {
  return Object.fromEntries((diffs || []).map((d) => [d.field, value]));
}

function selectedFieldNames(diffs, selectedMap) {
  if (!diffs?.length) return [];
  if (!selectedMap) return diffs.map((d) => d.field);
  return diffs.filter((d) => selectedMap[d.field]).map((d) => d.field);
}

function ProposedFieldDiffs({ diffs, selected, onToggle, onSelectAll, onSelectNone }) {
  if (!diffs?.length) {
    return <span className="text-xs text-muted-foreground">Sin cambios detectados</span>;
  }
  const selectedCount = diffs.filter((d) => selected?.[d.field]).length;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <span className="text-muted-foreground">
          {selectedCount}/{diffs.length} campos para aplicar
        </span>
        <button type="button" className="text-primary hover:underline" onClick={onSelectAll}>
          Todos
        </button>
        <button type="button" className="text-primary hover:underline" onClick={onSelectNone}>
          Ninguno
        </button>
      </div>
      <ul className="text-sm space-y-2 max-h-56 overflow-y-auto pr-1">
        {diffs.map((d, i) => (
          <li key={`${d.field}-${i}`} className="border-b border-border/50 pb-2 last:border-0 last:pb-0">
            <label className="flex gap-2 items-start cursor-pointer">
              <input
                type="checkbox"
                className="mt-1 size-4 shrink-0 accent-primary"
                checked={!!selected?.[d.field]}
                onChange={() => onToggle(d.field)}
                aria-label={`Aplicar cambio de ${d.label}`}
              />
              <span className="min-w-0 flex-1">
                {d.kind === 'image' ? (
                  <div className="space-y-1">
                    <span className="font-medium">{d.label}</span>
                    <div className="flex flex-wrap items-center gap-2">
                      {d.before ? (
                        <img
                          src={cachedStorageImageUrl(d.before)}
                          alt=""
                          className="h-14 w-auto max-w-[120px] rounded border object-contain bg-muted/30"
                        />
                      ) : (
                        <span className="text-xs text-muted-foreground">Sin imagen</span>
                      )}
                      <span className="text-muted-foreground">→</span>
                      {d.after ? (
                        <img
                          src={cachedStorageImageUrl(d.after)}
                          alt=""
                          className="h-14 w-auto max-w-[120px] rounded border object-contain bg-muted/30"
                        />
                      ) : (
                        <span className="text-xs text-muted-foreground">Quitar imagen</span>
                      )}
                    </div>
                  </div>
                ) : (
                  <div>
                    <span className="font-medium">{d.label}</span>
                    <div className="text-xs sm:text-sm mt-0.5 break-words">
                      <span className="text-muted-foreground line-through decoration-muted-foreground/70">
                        {formatCatalogDiffValue(d.field, d.before)}
                      </span>
                      <span className="mx-1 text-muted-foreground">→</span>
                      <span>{formatCatalogDiffValue(d.field, d.after)}</span>
                    </div>
                  </div>
                )}
              </span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}

function AdminSlotCatalog() {
  const { user } = useAuth();
  const { t } = useTranslation('catalog');
  const isAdmin = isLicenseAdminUser(user);

  const [tab, setTab] = useState('dashboard');
  const [pendingBarcodeEan, setPendingBarcodeEan] = useState(null);
  const [barcodeRefresh, setBarcodeRefresh] = useState(0);

  const [catalogStats, setCatalogStats] = useState(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsError, setStatsError] = useState(null);

  const [items, setItems] = useState([]);
  const itemSaveChainRef = useRef(new Map());
  const [itemsLoading, setItemsLoading] = useState(false);
  const [itemsError, setItemsError] = useState(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [refFilter, setRefFilter] = useState('');
  const [mfgBrandId, setMfgBrandId] = useState('');
  /** Filtro por hueco de datos (pestaña Ítems); vacío = sin filtro. */
  const [itemsMissingFilter, setItemsMissingFilter] = useState('');

  const [editOpen, setEditOpen] = useState(false);
  const [editMode, setEditMode] = useState('create');
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyItem);
  const [imageFile, setImageFile] = useState(null);
  /** URL guardada en servidor al editar (solo lectura en el formulario). */
  const [existingImageUrl, setExistingImageUrl] = useState(null);
  /** Si true, al guardar se elimina la imagen actual (salvo que se suba otra). */
  const [clearImage, setClearImage] = useState(false);
  /** Vista previa de archivo nuevo elegido (object URL). */
  const [newImageObjectUrl, setNewImageObjectUrl] = useState(null);
  const [formSaving, setFormSaving] = useState(false);
  const [imageDeleting, setImageDeleting] = useState(false);
  const [formTab, setFormTab] = useState('general');

  useEffect(() => {
    if (!imageFile) {
      setNewImageObjectUrl(null);
      return undefined;
    }
    const url = URL.createObjectURL(imageFile);
    setNewImageObjectUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [imageFile]);

  const [deleteId, setDeleteId] = useState(null);

  const [importFile, setImportFile] = useState(null);
  const [duplicateMode, setDuplicateMode] = useState('skip');
  const [importResult, setImportResult] = useState(null);
  const [importLoading, setImportLoading] = useState(false);
  const [importProgress, setImportProgress] = useState(null);

  const [chgReq, setChgReq] = useState([]);
  const [insReq, setInsReq] = useState([]);
  const [queuesLoading, setQueuesLoading] = useState(false);
  /** Por solicitud: { [field]: true } para los cambios que el admin quiere aplicar. */
  const [selectedChangeFields, setSelectedChangeFields] = useState({});

  const catalogTabOptions = useMemo(() => {
    const queueCount = chgReq.length + insReq.length;
    return [
      {
        value: 'dashboard',
        label: 'Dashboard',
        trigger: (
          <>
            <LayoutDashboard className="size-4 mr-1 inline" />
            Dashboard
          </>
        ),
      },
      {
        value: 'coverage',
        label: 'Cobertura técnica',
        trigger: (
          <>
            <Activity className="size-4 mr-1 inline" />
            Cobertura técnica
          </>
        ),
      },
      { value: 'items', label: 'Ítems' },
      {
        value: 'brands',
        label: 'Marcas',
        trigger: (
          <>
            <Tag className="size-4 mr-1 inline" />
            Marcas
          </>
        ),
      },
      {
        value: 'import',
        label: 'Importar',
        trigger: (
          <>
            <Upload className="size-4 mr-1 inline" />
            Importar
          </>
        ),
      },
      {
        value: 'queues',
        label: `Colas (${queueCount})`,
        trigger: (
          <>
            <GitPullRequest className="size-4 mr-1 inline" />
            Colas ({queueCount})
          </>
        ),
      },
      {
        value: 'barcodeMisses',
        label: 'Códigos sin ficha',
        trigger: (
          <>
            <Barcode className="size-4 mr-1 inline" />
            Códigos sin ficha
          </>
        ),
      },
      {
        value: 'stores',
        label: 'Tiendas',
        trigger: (
          <>
            <Store className="size-4 mr-1 inline" />
            Tiendas
          </>
        ),
      },
    ];
  }, [chgReq.length, insReq.length]);

  // Tiendas scrapeadas
  const emptyShopForm = {
    name: '',
    country_code: 'ES',
    logo_url: '',
    site_url: '',
    adapter_key: '',
    currency: 'EUR',
    active: true,
  };
  const [shops, setShops] = useState([]);
  const [shopsLoading, setShopsLoading] = useState(false);
  const [shopsFetchError, setShopsFetchError] = useState(null);
  const [clickStats, setClickStats] = useState([]);
  const [shopClickTotals, setShopClickTotals] = useState([]);
  const [clickStatsLoading, setClickStatsLoading] = useState(false);
  const [clickStatsDays, setClickStatsDays] = useState(30);
  const [offerShopId, setOfferShopId] = useState('');
  const [offerReference, setOfferReference] = useState('');
  const [offerUrl, setOfferUrl] = useState('');
  const [offerPrice, setOfferPrice] = useState('');
  const [offerInStock, setOfferInStock] = useState(true);
  const [offerSaving, setOfferSaving] = useState(false);
  const [offerStockFilter, setOfferStockFilter] = useState('in');
  const [manualOffers, setManualOffers] = useState([]);
  const [manualOffersLoading, setManualOffersLoading] = useState(false);
  const [offerMatches, setOfferMatches] = useState([]);
  const [offerMatchId, setOfferMatchId] = useState('');
  const [offerMatchState, setOfferMatchState] = useState('idle');
  const [offerPriceDrafts, setOfferPriceDrafts] = useState({});
  const [offerRowSaving, setOfferRowSaving] = useState(null);
  const [shopDialogOpen, setShopDialogOpen] = useState(false);
  const [shopSaving, setShopSaving] = useState(false);
  const [shopForm, setShopForm] = useState(emptyShopForm);
  const [shopEditId, setShopEditId] = useState(null);
  // Políticas
  const [policies, setPolicies] = useState([]);
  const [policiesLoading, setPoliciesLoading] = useState(false);
  const [policyDialogOpen, setPolicyDialogOpen] = useState(false);
  const [policyEditSlug, setPolicyEditSlug] = useState('');
  const [policyForm, setPolicyForm] = useState({ title: '', content_md: '' });
  const [policySaving, setPolicySaving] = useState(false);

  const [brandsAdmin, setBrandsAdmin] = useState([]);
  const [brandsTabLoading, setBrandsTabLoading] = useState(false);
  const [brandDialogOpen, setBrandDialogOpen] = useState(false);
  const [brandEditId, setBrandEditId] = useState(null);
  const [brandName, setBrandName] = useState('');
  const [brandReferencePrefix, setBrandReferencePrefix] = useState('');
  const [brandLogoFile, setBrandLogoFile] = useState(null);
  const [brandExistingLogo, setBrandExistingLogo] = useState(null);
  const [brandClearLogo, setBrandClearLogo] = useState(false);
  const [brandSaving, setBrandSaving] = useState(false);
  const [deleteBrandId, setDeleteBrandId] = useState(null);
  const [brandLogoPreviewUrl, setBrandLogoPreviewUrl] = useState(null);

  useEffect(() => {
    if (!brandLogoFile) {
      setBrandLogoPreviewUrl(null);
      return undefined;
    }
    const u = URL.createObjectURL(brandLogoFile);
    setBrandLogoPreviewUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [brandLogoFile]);

  const fetchCatalogStats = useCallback(async () => {
    setStatsLoading(true);
    setStatsError(null);
    try {
      const { data } = await api.get('/catalog/stats');
      setCatalogStats(data);
    } catch (e) {
      setStatsError(e.response?.data?.error || e.message || 'Error');
      setCatalogStats(null);
    } finally {
      setStatsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isAdmin || tab !== 'dashboard') return;
    fetchCatalogStats();
  }, [isAdmin, tab, fetchCatalogStats]);

  const fetchItems = useCallback(async () => {
    setItemsLoading(true);
    setItemsError(null);
    try {
      const { data } = await api.get('/catalog/items', {
        params: {
          page,
          limit: 20,
          reference: refFilter || undefined,
          manufacturer_id: mfgBrandId || undefined,
          missing: itemsMissingFilter || undefined,
        },
      });
      const tp = Number(data.totalPages) || 0;
      setTotalPages(tp);
      const lastValidPage = tp > 0 ? tp : 1;
      if (page > lastValidPage) {
        setPage(lastValidPage);
        return;
      }
      setItems(data.items ?? []);
    } catch (e) {
      setItemsError(e.response?.data?.error || e.message || 'Error');
      setItems([]);
    } finally {
      setItemsLoading(false);
    }
  }, [page, refFilter, mfgBrandId, itemsMissingFilter]);

  useEffect(() => {
    if (!isAdmin || tab !== 'items') return;
    fetchItems();
  }, [isAdmin, tab, fetchItems]);

  const fetchQueues = useCallback(async () => {
    setQueuesLoading(true);
    try {
      const [c, i] = await Promise.all([
        api.get('/catalog/change-requests', { params: { status: 'pending' } }),
        api.get('/catalog/insert-requests', { params: { status: 'pending' } }),
      ]);
      const nextChg = c.data.requests ?? [];
      setChgReq(nextChg);
      setSelectedChangeFields((prev) => {
        const next = {};
        for (const r of nextChg) {
          next[r.id] = prev[r.id] && Object.keys(prev[r.id]).length
            ? prev[r.id]
            : selectionMapFromDiffs(r.field_diffs, true);
        }
        return next;
      });
      setInsReq(i.data.requests ?? []);
    } catch {
      setChgReq([]);
      setInsReq([]);
    } finally {
      setQueuesLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    fetchQueues();
  }, [isAdmin, fetchQueues]);

  const fetchShops = useCallback(async () => {
    setShopsLoading(true);
    setShopsFetchError(null);
    try {
      const { data } = await api.get('/store-listings/admin/shops');
      setShops(data.shops ?? []);
    } catch (err) {
      setShops([]);
      const msg = err.response?.data?.error || err.message || 'No se pudieron cargar las tiendas';
      setShopsFetchError(msg);
      toast.error(msg);
    } finally {
      setShopsLoading(false);
    }
  }, []);

  const fetchManualOffers = useCallback(async () => {
    if (!offerShopId) {
      setManualOffers([]);
      return;
    }
    setManualOffersLoading(true);
    try {
      const { data } = await api.get('/store-listings/admin/offers', {
        params: { shop_id: offerShopId, stock: offerStockFilter },
      });
      setManualOffers(data.offers ?? []);
    } catch (err) {
      setManualOffers([]);
      toast.error(err.response?.data?.error || 'No se pudieron cargar las ofertas');
    } finally {
      setManualOffersLoading(false);
    }
  }, [offerShopId, offerStockFilter]);

  useEffect(() => {
    if (!offerShopId && shops.length > 0) setOfferShopId(shops[0].id);
  }, [shops, offerShopId]);

  useEffect(() => {
    if (!isAdmin || tab !== 'stores' || !offerShopId) return;
    fetchManualOffers();
  }, [isAdmin, tab, offerShopId, fetchManualOffers]);

  useEffect(() => {
    const reference = offerReference.trim();
    if (reference.length < 2) {
      setOfferMatches([]);
      setOfferMatchId('');
      setOfferMatchState('idle');
      return undefined;
    }
    let cancelled = false;
    setOfferMatchState('loading');
    const timer = setTimeout(async () => {
      try {
        const { data } = await api.get('/store-listings/admin/catalog-matches', {
          params: { reference },
        });
        if (cancelled) return;
        const matches = data.matches ?? [];
        setOfferMatches(matches);
        if (matches.length === 1) {
          setOfferMatchId(matches[0].id);
          setOfferMatchState('one');
        } else if (matches.length === 0) {
          setOfferMatchId('');
          setOfferMatchState('none');
        } else {
          setOfferMatchId('');
          setOfferMatchState('many');
        }
      } catch (err) {
        if (cancelled) return;
        setOfferMatches([]);
        setOfferMatchId('');
        setOfferMatchState('error');
        toast.error(err.response?.data?.error || 'No se pudo comprobar la referencia');
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [offerReference]);

  const saveManualOffer = async (e) => {
    e.preventDefault();
    if (!offerShopId) return;
    setOfferSaving(true);
    try {
      await api.post('/store-listings/admin/offers', {
        shop_id: offerShopId,
        reference: offerReference.trim(),
        catalog_item_id: offerMatchId,
        product_url: offerUrl.trim(),
        price: offerPrice.trim(),
        in_stock: offerInStock,
      });
      toast.success(offerInStock
        ? 'Precio publicado en la ficha'
        : 'Guardado sin stock. No aparece en la ficha.');
      setOfferReference('');
      setOfferUrl('');
      setOfferPrice('');
      setOfferInStock(true);
      fetchManualOffers();
    } catch (err) {
      toast.error(err.response?.data?.error || 'No se pudo guardar el precio');
    } finally {
      setOfferSaving(false);
    }
  };

  const catalogMatchLabel = (match) => {
    const via = match.matched_via === 'alias' && match.alias_reference
      ? ` · alias ${match.alias_reference}`
      : '';
    return `${match.manufacturer || 'Sin marca'} · ${match.reference} · ${match.model_name || 'Sin modelo'}${via}`;
  };

  const patchManualOffer = async (offerId, body, success) => {
    setOfferRowSaving(offerId);
    try {
      await api.patch(`/store-listings/admin/offers/${offerId}`, body);
      toast.success(success);
      if (body.price != null) {
        setOfferPriceDrafts((prev) => ({ ...prev, [offerId]: '' }));
      }
      fetchManualOffers();
    } catch (err) {
      toast.error(err.response?.data?.error || 'No se pudo actualizar el anuncio');
    } finally {
      setOfferRowSaving(null);
    }
  };

  const fetchClickStats = useCallback(async (days = clickStatsDays) => {
    setClickStatsLoading(true);
    try {
      const { data } = await api.get(`/store-listings/admin/clicks?days=${days}`);
      setClickStats(data.stats ?? []);
      setShopClickTotals(data.shops ?? []);
    } catch {
      setClickStats([]);
      setShopClickTotals([]);
    } finally {
      setClickStatsLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openShopDialog = (shop) => {
    if (shop) {
      setShopEditId(shop.id);
      setShopForm({
        name: shop.name || '',
        country_code: shop.country_code || 'ES',
        logo_url: shop.logo_url || '',
        site_url: shop.site_url || '',
        adapter_key: shop.adapter_key || '',
        currency: shop.currency || 'EUR',
        active: shop.active !== false,
      });
    } else {
      setShopEditId(null);
      setShopForm({ ...emptyShopForm });
    }
    setShopDialogOpen(true);
  };

  const saveShop = async (e) => {
    e.preventDefault();
    setShopSaving(true);
    try {
      const body = {
        ...shopForm,
        country_code: shopForm.country_code.trim().toUpperCase(),
        currency: (shopForm.currency || 'EUR').trim().toUpperCase(),
        logo_url: shopForm.logo_url.trim(),
        site_url: shopForm.site_url.trim(),
        adapter_key: shopForm.adapter_key.trim(),
        name: shopForm.name.trim(),
      };
      if (shopEditId) {
        const { data } = await api.put(`/store-listings/admin/shops/${shopEditId}`, body);
        setShops((prev) => prev.map((row) => (row.id === shopEditId ? data : row)));
      } else {
        const { data } = await api.post('/store-listings/admin/shops', body);
        setShops((prev) => [...prev, data].sort((a, b) => (
          String(a.country_code).localeCompare(String(b.country_code))
          || String(a.name).localeCompare(String(b.name), 'es')
        )));
      }
      setShopDialogOpen(false);
    } catch (err) {
      alert(err.response?.data?.error || 'Error al guardar la tienda');
    } finally {
      setShopSaving(false);
    }
  };

  const fetchPolicies = useCallback(async () => {
    setPoliciesLoading(true);
    try {
      const { data } = await api.get('/store-listings/admin/policies');
      setPolicies(data.policies ?? []);
    } catch {
      setPolicies([]);
    } finally {
      setPoliciesLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isAdmin || tab !== 'stores') return;
    fetchShops();
    fetchClickStats(clickStatsDays);
    fetchPolicies();
  }, [isAdmin, tab, fetchShops, fetchClickStats, fetchPolicies, clickStatsDays]);

  const openPolicyEdit = (policy) => {
    setPolicyEditSlug(policy.slug);
    setPolicyForm({ title: policy.title ?? '', content_md: policy.content_md ?? '' });
    setPolicyDialogOpen(true);
  };

  const savePolicy = async () => {
    setPolicySaving(true);
    try {
      const { data } = await api.put(`/store-listings/admin/policies/${policyEditSlug}`, policyForm);
      setPolicies((prev) => prev.map((p) => (p.slug === policyEditSlug ? data : p)));
      setPolicyDialogOpen(false);
    } catch (err) {
      alert(err.response?.data?.error || 'Error al guardar la política');
    } finally {
      setPolicySaving(false);
    }
  };

  const openBrandIncompleteItems = (brand) => {
    setRefFilter('');
    setMfgBrandId(brand.id);
    setItemsMissingFilter('weighted');
    setPage(1);
    setTab('items');
  };

  const fetchBrandsAdmin = useCallback(async () => {
    setBrandsTabLoading(true);
    try {
      const { data } = await api.get('/catalog/brands');
      setBrandsAdmin(data.brands ?? []);
    } catch {
      setBrandsAdmin([]);
    } finally {
      setBrandsTabLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isAdmin || tab !== 'brands') return;
    fetchBrandsAdmin();
  }, [isAdmin, tab, fetchBrandsAdmin]);

  const openCreateBrand = () => {
    setBrandEditId(null);
    setBrandName('');
    setBrandReferencePrefix('');
    setBrandLogoFile(null);
    setBrandExistingLogo(null);
    setBrandClearLogo(false);
    setBrandDialogOpen(true);
  };

  const openEditBrand = (row) => {
    setBrandEditId(row.id);
    setBrandName(row.name ?? '');
    setBrandReferencePrefix(row.reference_prefix != null ? String(row.reference_prefix) : '');
    setBrandLogoFile(null);
    const u = row.logo_url != null && String(row.logo_url).trim() ? String(row.logo_url) : null;
    setBrandExistingLogo(u);
    setBrandClearLogo(false);
    setBrandDialogOpen(true);
  };

  const saveBrand = async () => {
    const n = brandName.trim();
    if (!n) {
      alert('El nombre de la marca es obligatorio');
      return;
    }
    setBrandSaving(true);
    try {
      const fd = new FormData();
      fd.append('name', n);
      fd.append('reference_prefix', brandReferencePrefix.trim());
      if (brandLogoFile) fd.append('logo', brandLogoFile);
      if (brandEditId && brandClearLogo) fd.append('clear_logo', 'true');
      if (brandEditId) {
        await api.put(`/catalog/brands/${brandEditId}`, fd);
      } else {
        await api.post('/catalog/brands', fd);
      }
      setBrandDialogOpen(false);
      fetchBrandsAdmin();
    } catch (e) {
      alert(e.response?.data?.error || e.message || 'Error al guardar la marca');
    } finally {
      setBrandSaving(false);
    }
  };

  const confirmDeleteBrand = async () => {
    if (!deleteBrandId) return;
    try {
      await api.delete(`/catalog/brands/${deleteBrandId}`);
      setDeleteBrandId(null);
      fetchBrandsAdmin();
    } catch (e) {
      alert(e.response?.data?.error || e.message);
    }
  };

  const openCreate = () => {
    setPendingBarcodeEan(null);
    setEditMode('create');
    setEditingId(null);
    setForm(emptyItem);
    setImageFile(null);
    setExistingImageUrl(null);
    setClearImage(false);
    setNewImageObjectUrl(null);
    setFormTab('general');
    setEditOpen(true);
  };

  const openCreateWithEan = (storedEan, normalizedEan) => {
    setEditMode('create');
    setEditingId(null);
    setForm({ ...emptyItem, ean: storedEan || '' });
    setImageFile(null);
    setExistingImageUrl(null);
    setClearImage(false);
    setNewImageObjectUrl(null);
    setFormTab('general');
    setPendingBarcodeEan(normalizedEan || null);
    setEditOpen(true);
  };

  const openEdit = (row) => {
    setPendingBarcodeEan(null);
    setEditMode('edit');
    setEditingId(row.id);
    setForm({
      reference: row.reference ?? '',
      ean: row.ean ?? '',
      aliases: aliasesFormFromItem(row),
      manufacturer_id: row.manufacturer_id ?? '',
      model_name: row.model_name ?? '',
      vehicle_type: row.vehicle_type ?? '',
      traction: row.traction ?? '',
      motor_position: row.motor_position ?? '',
      commercial_release_year:
        row.commercial_release_year != null && row.commercial_release_year !== ''
          ? String(row.commercial_release_year)
          : '',
      dorsal: row.dorsal ?? '',
      limited_edition: Boolean(row.limited_edition),
      limited_edition_total:
        row.limited_edition_total != null && row.limited_edition_total !== ''
          ? String(row.limited_edition_total)
          : '',
      real_race_results_url: row.real_race_results_url != null ? String(row.real_race_results_url) : '',
      real_race_photos_url: row.real_race_photos_url != null ? String(row.real_race_photos_url) : '',
      discontinued: Boolean(row.discontinued),
      upcoming_release: Boolean(row.upcoming_release),
      ...techSpecFormFromRow(row),
    });
    setImageFile(null);
    const url = row.image_url != null && String(row.image_url).trim() ? String(row.image_url) : null;
    setExistingImageUrl(url);
    setClearImage(false);
    setNewImageObjectUrl(null);
    setFormTab('general');
    setEditOpen(true);
  };

  const openDuplicate = (row) => {
    setPendingBarcodeEan(null);
    setEditMode('duplicate');
    setEditingId(null);
    setForm({
      reference: '',
      ean: '',
      aliases: [],
      manufacturer_id: row.manufacturer_id ?? '',
      model_name: row.model_name ?? '',
      vehicle_type: row.vehicle_type ?? '',
      traction: row.traction ?? '',
      motor_position: row.motor_position ?? '',
      commercial_release_year:
        row.commercial_release_year != null && row.commercial_release_year !== ''
          ? String(row.commercial_release_year)
          : '',
      dorsal: row.dorsal ?? '',
      limited_edition: Boolean(row.limited_edition),
      limited_edition_total:
        row.limited_edition_total != null && row.limited_edition_total !== ''
          ? String(row.limited_edition_total)
          : '',
      real_race_results_url: row.real_race_results_url != null ? String(row.real_race_results_url) : '',
      real_race_photos_url: row.real_race_photos_url != null ? String(row.real_race_photos_url) : '',
      discontinued: Boolean(row.discontinued),
      upcoming_release: Boolean(row.upcoming_release),
      ...techSpecFormFromRow(row),
    });
    setImageFile(null);
    setExistingImageUrl(null);
    setClearImage(false);
    setNewImageObjectUrl(null);
    setFormTab('general');
    setEditOpen(true);
  };

  const saveItem = async () => {
    if (!form.manufacturer_id?.trim()) {
      alert('Selecciona una marca registrada');
      return;
    }
    const invalidSpec = validateTechSpecForm(form);
    if (invalidSpec) {
      setFormTab('tech');
      alert(t('techSpecs.invalidNumber', { field: t(`techSpecs.fields.${invalidSpec}`) }));
      return;
    }
    setFormSaving(true);
    try {
      const fd = new FormData();
      fd.append('reference', form.reference);
      fd.append('ean', form.ean ?? '');
      fd.append('aliases', JSON.stringify(aliasesPayloadFromForm(form.aliases)));
      fd.append('manufacturer_id', form.manufacturer_id);
      fd.append('model_name', form.model_name);
      if (form.vehicle_type) fd.append('vehicle_type', form.vehicle_type);
      fd.append('traction', form.traction ?? '');
      fd.append('motor_position', form.motor_position ?? '');
      fd.append('commercial_release_year', form.commercial_release_year ?? '');
      fd.append('dorsal', form.dorsal ?? '');
      fd.append('limited_edition', form.limited_edition ? 'true' : 'false');
      fd.append(
        'limited_edition_total',
        form.limited_edition && String(form.limited_edition_total ?? '').trim() !== ''
          ? String(form.limited_edition_total).trim()
          : '',
      );
      fd.append('discontinued', form.discontinued ? 'true' : 'false');
      fd.append('upcoming_release', form.upcoming_release ? 'true' : 'false');
      fd.append('real_race_results_url', form.real_race_results_url?.trim() ?? '');
      fd.append('real_race_photos_url', form.real_race_photos_url?.trim() ?? '');
      appendTechSpecsToFormData(fd, form);
      if (imageFile) fd.append('image', imageFile);
      if (editMode === 'edit' && clearImage && !imageFile) fd.append('clear_image', 'true');

      let createdItem = null;
      if (editMode === 'create' || editMode === 'duplicate') {
        const created = await api.post('/catalog/items', fd);
        createdItem = created.data;
      } else {
        await api.put(`/catalog/items/${editingId}`, fd);
      }
      if (pendingBarcodeEan && createdItem?.id) {
        try {
          await api.post(
            `/catalog/admin/barcode-misses/${encodeURIComponent(pendingBarcodeEan)}/created`,
            { catalog_item_id: createdItem.id },
          );
          setBarcodeRefresh((n) => n + 1);
        } catch (err) {
          toast.error(err.response?.data?.error || 'La ficha se creó, pero el código sigue pendiente');
        }
        setPendingBarcodeEan(null);
      }
      setEditOpen(false);
      fetchItems();
    } catch (e) {
      alert(e.response?.data?.error || e.message || 'Error al guardar');
    } finally {
      setFormSaving(false);
    }
  };

  const removeExistingImageNow = async () => {
    if (editMode !== 'edit' || !editingId || !existingImageUrl || imageFile) return;
    setImageDeleting(true);
    try {
      await api.delete(`/catalog/items/${editingId}/image`);
      setExistingImageUrl(null);
      setClearImage(false);
      setItems((prev) =>
        prev.map((row) => (row.id === editingId ? { ...row, image_url: null } : row)),
      );
      toast.success('Imagen eliminada');
    } catch (e) {
      alert(e.response?.data?.error || e.message || 'Error al eliminar la imagen');
    } finally {
      setImageDeleting(false);
    }
  };

  const patchCatalogItemFields = useCallback((id, body) => {
    const run = async () => {
      let snapshot = null;
      setItems((prev) => {
        const row = prev.find((r) => r.id === id);
        snapshot = row ? { ...row } : null;
        if (!row) return prev;
        const nextRow = { ...row };
        for (const key of Object.keys(body)) {
          const raw = body[key];
          nextRow[key] = raw == null || String(raw).trim() === '' ? null : raw;
        }
        return prev.map((r) => (r.id === id ? nextRow : r));
      });
      try {
        const { data } = await api.put(`/catalog/items/${id}`, body);
        setItems((prev) =>
          prev.map((row) => {
            if (row.id !== id) return row;
            const patch = {};
            for (const key of Object.keys(body)) {
              if (!catalogInlineFieldEquals(row[key], body[key])) continue;
              if (data && Object.prototype.hasOwnProperty.call(data, key)) {
                patch[key] = data[key];
              }
            }
            return { ...row, ...patch };
          }),
        );
        return data;
      } catch (e) {
        if (snapshot) {
          setItems((prev) =>
            prev.map((row) => {
              if (row.id !== id) return row;
              const restored = { ...row };
              for (const key of Object.keys(body)) {
                if (!catalogInlineFieldEquals(row[key], body[key])) continue;
                restored[key] = snapshot[key];
              }
              return restored;
            }),
          );
        }
        toast.error(e.response?.data?.error || e.message || 'Error al guardar');
        throw e;
      }
    };

    const prev = itemSaveChainRef.current.get(id) || Promise.resolve();
    const next = prev.catch(() => {}).then(run);
    itemSaveChainRef.current.set(id, next);
    return next;
  }, []);

  const confirmDelete = async () => {
    if (!deleteId) return;
    try {
      await api.delete(`/catalog/items/${deleteId}`);
      setDeleteId(null);
      fetchItems();
    } catch (e) {
      alert(e.response?.data?.error || e.message);
    }
  };

  const runImport = async () => {
    if (!importFile) return;
    setImportLoading(true);
    setImportResult(null);
    setImportProgress({ current: 0, total: 0 });
    try {
      const data = await runCatalogImportStream(importFile, duplicateMode, (current, total) => {
        setImportProgress({ current, total });
      });
      setImportResult(data);
      fetchItems();
    } catch (e) {
      setImportResult({ error: e.message || 'Error al importar' });
    } finally {
      setImportLoading(false);
      setImportProgress(null);
    }
  };

  const toggleChangeField = (requestId, field) => {
    setSelectedChangeFields((prev) => ({
      ...prev,
      [requestId]: {
        ...(prev[requestId] || {}),
        [field]: !prev[requestId]?.[field],
      },
    }));
  };

  const setChangeFieldsSelected = (requestId, diffs, value) => {
    setSelectedChangeFields((prev) => ({
      ...prev,
      [requestId]: selectionMapFromDiffs(diffs, value),
    }));
  };

  const approveChg = async (id) => {
    const request = chgReq.find((r) => r.id === id);
    const diffs = request?.field_diffs || [];
    const fields = selectedFieldNames(diffs, selectedChangeFields[id]);
    if (diffs.length > 0 && fields.length === 0) {
      alert('Selecciona al menos un campo para aprobar, o rechaza la solicitud.');
      return;
    }
    try {
      const body = diffs.length > 0 ? { fields } : {};
      await api.post(`/catalog/change-requests/${id}/approve`, body);
      fetchQueues();
      fetchItems();
    } catch (e) {
      alert(e.response?.data?.error || e.message);
    }
  };

  const rejectChg = async (id) => {
    const reason = window.prompt('Motivo (opcional)') ?? '';
    try {
      await api.post(`/catalog/change-requests/${id}/reject`, { reason });
      fetchQueues();
    } catch (e) {
      alert(e.response?.data?.error || e.message);
    }
  };

  const approveIns = async (id) => {
    try {
      await api.post(`/catalog/insert-requests/${id}/approve`);
      fetchQueues();
      fetchItems();
    } catch (e) {
      alert(e.response?.data?.error || e.message);
    }
  };

  const rejectIns = async (id) => {
    const reason = window.prompt('Motivo (opcional)') ?? '';
    try {
      await api.post(`/catalog/insert-requests/${id}/reject`, { reason });
      fetchQueues();
    } catch (e) {
      alert(e.response?.data?.error || e.message);
    }
  };

  if (!isAdmin) {
    return <Navigate to="/vehicles" replace />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Database className="size-7" />
            Catálogo slot
          </h1>
          <p className="text-sm text-muted-foreground">Gestión del catálogo colaborativo (solo administradores).</p>
        </div>
        <Button onClick={openCreate}>
          <PlusCircle className="size-4 mr-2" />
          Nuevo ítem
        </Button>
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <ResponsiveTabsNav
          value={tab}
          onValueChange={setTab}
          options={catalogTabOptions}
          listClassName="sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-8"
          mobileLabel="Sección del catálogo"
        />

        <TabsContent value="coverage" className="mt-4">
          {tab === 'coverage' ? <AdminCatalogSpecCoverage /> : null}
        </TabsContent>

        <TabsContent value="barcodeMisses" className="mt-4">
          {tab === 'barcodeMisses' ? (
            <AdminBarcodeMisses onCreateWithEan={openCreateWithEan} refreshKey={barcodeRefresh} />
          ) : null}
        </TabsContent>

        <TabsContent value="dashboard" className="space-y-4 mt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-semibold">Métricas del catálogo</h2>
              <p className="text-sm text-muted-foreground">
                Completitud ponderada (6 campos; la marca no entra). Imagen 30%; nombre, tipo, tracción, motor y año de comercialización 14% cada uno.
              </p>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={() => fetchCatalogStats()} disabled={statsLoading}>
              {statsLoading ? 'Actualizando…' : 'Actualizar'}
            </Button>
          </div>
          {statsLoading && !catalogStats ? (
            <Spinner className="mx-auto" />
          ) : statsError ? (
            <Alert variant="destructive">
              <AlertDescription>{statsError}</AlertDescription>
            </Alert>
          ) : catalogStats ? (
            <>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">Ítems en catálogo</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <p className="text-3xl font-bold tabular-nums">{catalogStats.totalItems}</p>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">Completitud media (ponderada)</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <p className="text-3xl font-bold tabular-nums">
                      {catalogStats.weightedCompletenessPercent}%
                    </p>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">Ítems 100% completos</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <p className="text-3xl font-bold tabular-nums">
                      {catalogStats.fullyCompletePercent}%
                    </p>
                    <p className="text-xs text-muted-foreground mt-1">
                      {catalogStats.fullyCompleteCount} de {catalogStats.totalItems}
                    </p>
                  </CardContent>
                </Card>
                <Card className="sm:col-span-2 lg:col-span-1">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">Pesos (API)</CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs text-muted-foreground space-y-1 font-mono">
                    <div>imagen {Math.round((catalogStats.weights?.image_url ?? 0.3) * 100)}%</div>
                    <div>
                      nombre / tipo / tracción / motor / año{' '}
                      {Math.round((catalogStats.weights?.model_name ?? 0.14) * 100)}% c/u
                    </div>
                  </CardContent>
                </Card>
              </div>
              <div className="grid gap-4 lg:grid-cols-2">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Huecos en datos</CardTitle>
                    <CardDescription>
                      Conteos absolutos y % sobre el total de ítems. Pulsa una fila para listar solo esos ítems en la pestaña
                      Ítems.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="divide-y divide-border/60">
                    {[
                      {
                        key: 'withoutImage',
                        label: 'Sin imagen',
                        n: catalogStats.missing?.withoutImage ?? 0,
                      },
                      {
                        key: 'withoutVehicleType',
                        label: 'Sin tipo',
                        n: catalogStats.missing?.withoutVehicleType ?? 0,
                      },
                      {
                        key: 'withoutTraction',
                        label: 'Sin tracción',
                        n: catalogStats.missing?.withoutTraction ?? 0,
                      },
                      {
                        key: 'withoutMotor',
                        label: 'Sin motor (posición)',
                        n: catalogStats.missing?.withoutMotor ?? 0,
                      },
                      {
                        key: 'withoutYear',
                        label: 'Sin año de comercialización',
                        n: catalogStats.missing?.withoutYear ?? 0,
                      },
                      {
                        key: 'withoutDorsal',
                        label: 'Sin dorsal',
                        n: catalogStats.missing?.withoutDorsal ?? 0,
                      },
                    ].map((row) => {
                      const t = catalogStats.totalItems || 1;
                      const pct = Math.round(((row.n / t) * 10000)) / 100;
                      const missingParam = CATALOG_ITEMS_MISSING[row.key];
                      return (
                        <button
                          key={row.key}
                          type="button"
                          className="flex w-full flex-wrap items-center justify-between gap-2 py-2 text-left transition-colors first:pt-0 last:pb-0 hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          onClick={() => {
                            setPage(1);
                            setItemsMissingFilter(missingParam);
                            setTab('items');
                          }}
                        >
                          <span className="text-sm">{row.label}</span>
                          <span className="text-sm tabular-nums">
                            <strong>{row.n}</strong>
                            <span className="text-muted-foreground"> ({pct}%)</span>
                          </span>
                        </button>
                      );
                    })}
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Huecos (gráfico)</CardTitle>
                  </CardHeader>
                  <CardContent className="h-[min(320px,50vh)] w-full min-h-[240px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={[
                          { label: 'Sin imagen', value: catalogStats.missing?.withoutImage ?? 0 },
                          { label: 'Sin tipo', value: catalogStats.missing?.withoutVehicleType ?? 0 },
                          { label: 'Sin tracción', value: catalogStats.missing?.withoutTraction ?? 0 },
                          { label: 'Sin motor', value: catalogStats.missing?.withoutMotor ?? 0 },
                          { label: 'Sin año', value: catalogStats.missing?.withoutYear ?? 0 },
                          { label: 'Sin dorsal', value: catalogStats.missing?.withoutDorsal ?? 0 },
                        ]}
                        margin={{ top: 8, right: 8, left: 0, bottom: 48 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                        <XAxis dataKey="label" tick={{ fontSize: 11 }} interval={0} angle={-25} textAnchor="end" height={56} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                        <Tooltip
                          contentStyle={{ background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))' }}
                          formatter={(v) => [v, 'Ítems']}
                        />
                        <Bar dataKey="value" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} name="Ítems" />
                      </BarChart>
                    </ResponsiveContainer>
                  </CardContent>
                </Card>
              </div>
            </>
          ) : null}
        </TabsContent>

        <TabsContent value="items" className="space-y-4 mt-4">
          <Card>
            <CardHeader>
              <CardTitle>Listado</CardTitle>
              <CardDescription>
                Listado con todas las referencias del catálogo.              
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  placeholder="Filtrar referencia"
                  value={refFilter}
                  onChange={e => { setRefFilter(e.target.value); setPage(1); }}
                  className="max-w-xs"
                />
                <div className="w-full max-w-xs shrink-0">
                  <CatalogBrandSelect
                    showLabel={false}
                    emptyOptionLabel="Todas las marcas"
                    required={false}
                    value={mfgBrandId}
                    onChange={(id) => {
                      setMfgBrandId(id);
                      setPage(1);
                    }}
                    id="admin-catalog-filter-brand"
                  />
                </div>
                <div className="w-full max-w-xs shrink-0">
                  <Select
                    value={itemsMissingFilter === '' ? '__all__' : itemsMissingFilter}
                    onValueChange={(v) => {
                      setPage(1);
                      setItemsMissingFilter(v === '__all__' ? '' : v);
                    }}
                  >
                    <SelectTrigger id="admin-catalog-filter-missing" className="w-full">
                      <SelectValue placeholder="Filtrar por hueco en datos" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__all__">{CATALOG_MISSING_FILTER_LABELS['']}</SelectItem>
                      <SelectItem value="weighted">{CATALOG_MISSING_FILTER_LABELS.weighted}</SelectItem>
                      <SelectItem value="image">{CATALOG_MISSING_FILTER_LABELS.image}</SelectItem>
                      <SelectItem value="vehicle_type">{CATALOG_MISSING_FILTER_LABELS.vehicle_type}</SelectItem>
                      <SelectItem value="traction">{CATALOG_MISSING_FILTER_LABELS.traction}</SelectItem>
                      <SelectItem value="motor">{CATALOG_MISSING_FILTER_LABELS.motor}</SelectItem>
                      <SelectItem value="year">{CATALOG_MISSING_FILTER_LABELS.year}</SelectItem>
                      <SelectItem value="dorsal">{CATALOG_MISSING_FILTER_LABELS.dorsal}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <Button type="button" variant="secondary" onClick={() => fetchItems()}>
                  Aplicar
                </Button>
              </div>
              {itemsLoading ? (
                <Spinner className="mx-auto" />
              ) : itemsError ? (
                <Alert variant="destructive">
                  <AlertDescription>{itemsError}</AlertDescription>
                </Alert>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Imagen</TableHead>
                      <TableHead>Referencia</TableHead>
                      <TableHead>Marca</TableHead>
                      <TableHead>Nombre</TableHead>
                      <TableHead>Tipo</TableHead>
                      <TableHead>Tracción</TableHead>
                      <TableHead>Motor</TableHead>
                      <TableHead>Año</TableHead>
                      <TableHead>Dorsal</TableHead>
                      <TableHead className="w-0 text-right align-top">Acciones</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {items.map(row => (
                      <TableRow key={row.id}>
                        <TableCell>
                          {row.image_url ? (
                            <CatalogListingImage
                              imageUrl={row.image_url}
                              alt=""
                              className="h-12 w-auto max-w-[5rem] rounded border object-contain bg-muted/30"
                              sizes="80px"
                            />
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell className="font-mono text-sm">{row.reference}</TableCell>
                        <TableCell>{row.manufacturer}</TableCell>
                        <TableCell>{row.model_name}</TableCell>
                        <CatalogListingInlineCells row={row} onPatch={patchCatalogItemFields} />
                        <TableCell className="align-top text-right">
                          <div className="inline-flex min-w-[12.5rem] max-w-[16rem] flex-col items-stretch gap-2 sm:min-w-[17rem] sm:max-w-none">
                            <Button size="sm" variant="outline" className="w-full justify-center" asChild>
                              <Link
                                to={`/catalogo/${row.id}/${catalogSlugify(row.model_name || row.reference)}`}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                <ExternalLink className="size-3.5 mr-1 inline-block shrink-0 align-text-bottom" aria-hidden />
                                Ficha pública
                              </Link>
                            </Button>
                            <div className="grid grid-cols-2 gap-2">
                              <Button size="sm" variant="outline" className="w-full" onClick={() => openEdit(row)}>
                                Editar
                              </Button>
                              <Button size="sm" variant="outline" className="w-full" onClick={() => openDuplicate(row)}>
                                Duplicar
                              </Button>
                            </div>
                            <Button
                              size="sm"
                              variant="destructive"
                              className="w-full"
                              onClick={() => setDeleteId(row.id)}
                            >
                              Eliminar
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
              <PageRangePagination
                page={page}
                totalPages={totalPages || 1}
                onPageChange={setPage}
                disabled={itemsLoading}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="brands" className="space-y-4 mt-4">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
              <div>
                <CardTitle>Marcas del catálogo</CardTitle>
                <CardDescription>
                  Nombre canónico único (comparación sin distinguir mayúsculas). Logo opcional. Los ítems e importaciones deben usar estas marcas.
                  La completitud ponderada (imagen 30%; nombre, tipo, tracción, motor y año 14% cada uno) es un enlace a los ítems de esa marca a los que les falta alguno de esos datos.
                </CardDescription>
              </div>
              <Button type="button" onClick={openCreateBrand}>
                <PlusCircle className="size-4 mr-2" />
                Nueva marca
              </Button>
            </CardHeader>
            <CardContent>
              {brandsTabLoading ? (
                <Spinner className="mx-auto" />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-24">Logo</TableHead>
                      <TableHead>Nombre</TableHead>
                      <TableHead className="hidden md:table-cell w-[100px]">Prefijo ref.</TableHead>
                      <TableHead className="text-right whitespace-nowrap">Ítems</TableHead>
                      <TableHead className="text-right whitespace-nowrap">Completitud</TableHead>
                      <TableHead className="hidden sm:table-cell">Creada</TableHead>
                      <TableHead className="text-right">Acciones</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {brandsAdmin.map((b) => (
                      <TableRow key={b.id}>
                        <TableCell>
                          {b.logo_url ? (
                            <img
                              src={cachedStorageImageUrl(b.logo_url)}
                              alt=""
                              className="h-10 w-10 rounded object-contain border bg-muted/30"
                            />
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell className="font-medium">{b.name}</TableCell>
                        <TableCell className="hidden md:table-cell font-mono text-sm">
                          {b.reference_prefix != null && String(b.reference_prefix).trim()
                            ? String(b.reference_prefix)
                            : '—'}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {Number.isFinite(b.catalog_items_count) ? b.catalog_items_count : 0}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          <BrandWeightedCompletenessCell
                            brand={b}
                            onOpenIncomplete={openBrandIncompleteItems}
                          />
                        </TableCell>
                        <TableCell className="hidden sm:table-cell text-sm text-muted-foreground">
                          {b.created_at
                            ? new Date(b.created_at).toLocaleDateString('es-ES')
                            : '—'}
                        </TableCell>
                        <TableCell className="text-right space-x-2">
                          <Button size="sm" variant="outline" onClick={() => openEditBrand(b)}>
                            Editar
                          </Button>
                          <Button size="sm" variant="destructive" onClick={() => setDeleteBrandId(b.id)}>
                            Eliminar
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="import" className="space-y-4 mt-4">
          <Card>
            <CardHeader>
              <CardTitle>Importar CSV o Excel</CardTitle>
              <CardDescription>
                La primera fila debe ser cabecera. La columna de marca (manufacturer / Marca) debe coincidir con el nombre de una marca registrada; si no, la fila fallará con un mensaje explícito.
                No hay importación JSON ni PDF: usa CSV o Excel; el PDF no está soportado.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 max-w-lg">
              <div className="space-y-2">
                <Label>Archivo</Label>
                <Input type="file" accept=".csv,.xlsx,.xlsm,.xlsb,.xls,.xltx,.xltm" onChange={e => setImportFile(e.target.files?.[0] || null)} />
              </div>
              <div className="space-y-2">
                <Label>Si la referencia y la marca ya existen</Label>
                <Select value={duplicateMode} onValueChange={setDuplicateMode}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="skip">Omitir fila</SelectItem>
                    <SelectItem value="update">Actualizar marca/nombre/año</SelectItem>
                    <SelectItem value="fail">Registrar error y continuar</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <Button onClick={runImport} disabled={!importFile || importLoading}>
                {importLoading ? 'Importando…' : 'Importar'}
              </Button>
              {importLoading && importProgress && (
                <div className="space-y-2 max-w-md">
                  <p className="text-sm text-muted-foreground">
                    {importProgress.total > 0
                      ? `Procesando filas: ${importProgress.current} / ${importProgress.total}`
                      : 'Leyendo archivo…'}
                  </p>
                  <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                    <div
                      className="h-full bg-primary transition-[width] duration-150 ease-out rounded-full"
                      style={{
                        width:
                          importProgress.total > 0
                            ? `${Math.min(100, (importProgress.current / importProgress.total) * 100)}%`
                            : '0%',
                      }}
                    />
                  </div>
                </div>
              )}
              {importResult && (
                <pre className="text-xs bg-muted p-3 rounded-md overflow-auto max-h-64">
                  {JSON.stringify(importResult, null, 2)}
                </pre>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="queues" className="space-y-4 mt-4">
          {queuesLoading ? (
            <Spinner className="mx-auto" />
          ) : (
            <>
              <Card>
                <CardHeader>
                  <CardTitle>Ediciones propuestas</CardTitle>
                  <CardDescription>
                    Comparación respecto a la ficha actual. Marca los campos a aplicar (todos por
                    defecto); los no marcados se descartan. Aprobar aplica la selección; Rechazar
                    descarta toda la propuesta.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {chgReq.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No hay solicitudes pendientes.</p>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Ítem</TableHead>
                          <TableHead className="min-w-[280px]">Cambios propuestos</TableHead>
                          <TableHead className="whitespace-nowrap">Solicitante</TableHead>
                          <TableHead className="whitespace-nowrap">Recibida</TableHead>
                          <TableHead className="text-right">Acciones</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {chgReq.map(r => (
                          <TableRow key={r.id}>
                            <TableCell>
                              {r.catalog_item_summary ? (
                                <div className="space-y-0.5">
                                  <Link
                                    to={`/catalogo/${r.catalog_item_summary.id}`}
                                    className="font-mono text-sm text-primary hover:underline"
                                  >
                                    {r.catalog_item_summary.reference}
                                  </Link>
                                  <div className="text-xs text-muted-foreground">
                                    {r.catalog_item_summary.manufacturer} — {r.catalog_item_summary.model_name}
                                  </div>
                                </div>
                              ) : (
                                <span className="text-xs text-muted-foreground">
                                  {r.catalog_item_id
                                    ? `Ficha no encontrada (id en solicitud)`
                                    : '—'}
                                </span>
                              )}
                            </TableCell>
                            <TableCell className="align-top">
                              <ProposedFieldDiffs
                                diffs={r.field_diffs}
                                selected={selectedChangeFields[r.id]}
                                onToggle={(field) => toggleChangeField(r.id, field)}
                                onSelectAll={() => setChangeFieldsSelected(r.id, r.field_diffs, true)}
                                onSelectNone={() => setChangeFieldsSelected(r.id, r.field_diffs, false)}
                              />
                            </TableCell>
                            <TableCell className="align-top text-xs break-all max-w-[14rem]">
                              {r.submitter_email ?? '—'}
                            </TableCell>
                            <TableCell className="align-top text-xs text-muted-foreground whitespace-nowrap">
                              {r.created_at
                                ? new Date(r.created_at).toLocaleString('es-ES', {
                                    dateStyle: 'short',
                                    timeStyle: 'short',
                                  })
                                : '—'}
                            </TableCell>
                            <TableCell className="text-right align-top space-x-2">
                              {(() => {
                                const diffs = r.field_diffs || [];
                                const selectedCount = selectedFieldNames(diffs, selectedChangeFields[r.id]).length;
                                const allSelected = diffs.length === 0 || selectedCount === diffs.length;
                                return (
                                  <Button
                                    size="sm"
                                    onClick={() => approveChg(r.id)}
                                    disabled={diffs.length > 0 && selectedCount === 0}
                                  >
                                    {allSelected ? 'Aprobar' : 'Aprobar seleccionados'}
                                  </Button>
                                );
                              })()}
                              <Button size="sm" variant="outline" onClick={() => rejectChg(r.id)}>Rechazar</Button>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle>Altas propuestas</CardTitle>
                  <CardDescription>
                    Datos enviados por el usuario para crear una nueva ficha.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {insReq.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No hay solicitudes pendientes.</p>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Referencia</TableHead>
                          <TableHead>Marca / Nombre</TableHead>
                          <TableHead>Tipo</TableHead>
                          <TableHead>Tracción / motor</TableHead>
                          <TableHead>Año</TableHead>
                          <TableHead className="whitespace-nowrap">Desc. / próx.</TableHead>
                          <TableHead className="w-16">Img.</TableHead>
                          <TableHead className="text-xs max-w-[14rem]">Solicitante</TableHead>
                          <TableHead className="text-right">Acciones</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {insReq.map(r => (
                          <TableRow key={r.id}>
                            <TableCell className="font-mono text-sm">{r.proposed_reference}</TableCell>
                            <TableCell>{r.proposed_manufacturer} — {r.proposed_model_name}</TableCell>
                            <TableCell>{r.proposed_vehicle_type || '—'}</TableCell>
                            <TableCell className="text-sm">
                              {[r.proposed_traction, r.proposed_motor_position ? labelMotorPosition(r.proposed_motor_position) : null]
                                .filter(Boolean)
                                .join(' · ') || '—'}
                            </TableCell>
                            <TableCell>{r.proposed_commercial_release_year ?? '—'}</TableCell>
                            <TableCell className="text-xs">
                              {[r.proposed_discontinued ? 'Descatalogado' : null, r.proposed_upcoming_release ? 'Próx. lanzamiento' : null]
                                .filter(Boolean)
                                .join(' · ') || '—'}
                            </TableCell>
                            <TableCell>
                              {r.proposed_image_url ? (
                                <img
                                  src={cachedStorageImageUrl(r.proposed_image_url)}
                                  alt=""
                                  className="h-11 w-11 rounded border object-contain bg-muted/30"
                                />
                              ) : (
                                <span className="text-xs text-muted-foreground">—</span>
                              )}
                            </TableCell>
                            <TableCell className="text-xs break-all max-w-[14rem] align-top">
                              {r.submitter_email ?? '—'}
                            </TableCell>
                            <TableCell className="text-right space-x-2">
                              <Button size="sm" onClick={() => approveIns(r.id)}>Aprobar</Button>
                              <Button size="sm" variant="outline" onClick={() => rejectIns(r.id)}>Rechazar</Button>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </CardContent>
              </Card>
            </>
          )}
        </TabsContent>

        {/* ==================== TIENDAS ==================== */}
        <TabsContent value="stores" className="space-y-6 mt-4">
          {/* Tiendas */}
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <CardTitle className="text-base flex items-center gap-2">
                  <Store className="size-4" />
                  Tiendas
                </CardTitle>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    onClick={() => openShopDialog(null)}
                  >
                    <PlusCircle className="size-4 mr-1.5" />
                    Crear tienda
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={fetchShops}
                    disabled={shopsLoading}
                  >
                    {shopsLoading ? 'Cargando…' : 'Actualizar'}
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {shopsLoading ? (
                <div className="flex justify-center py-8">
                  <Spinner className="size-5" />
                </div>
              ) : shops.length === 0 ? (
                <div className="py-8 px-4 space-y-3">
                  {shopsFetchError ? (
                    <Alert variant="destructive">
                      <AlertDescription className="text-sm">{shopsFetchError}</AlertDescription>
                    </Alert>
                  ) : (
                    <p className="text-sm text-muted-foreground text-center">
                      No hay tiendas. El cron solo busca productos en las tiendas con un adaptador registrado.
                    </p>
                  )}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Tienda</TableHead>
                        <TableHead>País</TableHead>
                        <TableHead>Adaptador</TableHead>
                        <TableHead className="text-center">Activa</TableHead>
                        <TableHead className="text-right">Acciones</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {shops.map((s) => (
                        <TableRow key={s.id}>
                          <TableCell>
                            <div className="flex items-center gap-2">
                              {s.logo_url ? (
                                <img
                                  src={s.logo_url}
                                  alt=""
                                  className="h-8 w-12 shrink-0 rounded-md object-contain bg-muted border border-border"
                                />
                              ) : (
                                <div className="h-8 w-12 shrink-0 rounded-md bg-muted flex items-center justify-center text-xs font-semibold text-muted-foreground border border-border">
                                  {(s.name || '?')[0].toUpperCase()}
                                </div>
                              )}
                              <div>
                                <p className="text-sm font-medium">{s.name}</p>
                                {s.site_url && (
                                  <a
                                    href={s.site_url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-xs text-primary hover:underline"
                                  >
                                    Web
                                  </a>
                                )}
                              </div>
                            </div>
                          </TableCell>
                          <TableCell className="text-sm font-mono">{s.country_code}</TableCell>
                          <TableCell className="text-xs font-mono">{s.adapter_key}</TableCell>
                          <TableCell className="text-center">
                            {s.active ? (
                              <Badge variant="default" className="text-xs">Sí</Badge>
                            ) : (
                              <Badge variant="outline" className="text-xs text-muted-foreground">No</Badge>
                            )}
                          </TableCell>
                          <TableCell className="text-right">
                            <Button size="sm" variant="outline" onClick={() => openShopDialog(s)}>
                              Editar
                            </Button>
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
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Precios a mano</CardTitle>
              <CardDescription>
                Publica un precio ahora mismo, sin esperar al cron. Por defecto se listan las que están en stock, que son las que salen en la ficha.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <form onSubmit={saveManualOffer} className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="offer-shop">Tienda</Label>
                  <Select value={offerShopId} onValueChange={setOfferShopId}>
                    <SelectTrigger id="offer-shop">
                      <SelectValue placeholder="Elige una tienda" />
                    </SelectTrigger>
                    <SelectContent>
                      {shops.map((shop) => (
                        <SelectItem key={shop.id} value={shop.id}>{shop.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="offer-reference">Referencia</Label>
                  <Input
                    id="offer-reference"
                    value={offerReference}
                    onChange={(e) => setOfferReference(e.target.value)}
                    placeholder="E2065"
                    autoComplete="off"
                  />
                  {offerMatchState === 'loading' && (
                    <p className="text-xs text-muted-foreground">Buscando en el catálogo…</p>
                  )}
                  {offerMatchState === 'none' && (
                    <p className="text-xs text-destructive">No está en el catálogo</p>
                  )}
                  {offerMatchState === 'one' && offerMatches[0] && (
                    <p className="text-xs text-muted-foreground">{catalogMatchLabel(offerMatches[0])}</p>
                  )}
                  {offerMatchState === 'many' && (
                    <Select value={offerMatchId || undefined} onValueChange={setOfferMatchId}>
                      <SelectTrigger aria-label="Elegir ficha">
                        <SelectValue placeholder="Hay varias marcas. Elige la ficha" />
                      </SelectTrigger>
                      <SelectContent>
                        {offerMatches.map((match) => (
                          <SelectItem key={match.id} value={match.id}>{catalogMatchLabel(match)}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="offer-url">URL del producto</Label>
                  <Input
                    id="offer-url"
                    value={offerUrl}
                    onChange={(e) => setOfferUrl(e.target.value)}
                    placeholder="https://"
                    autoComplete="off"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="offer-price">Precio</Label>
                  <Input
                    id="offer-price"
                    inputMode="decimal"
                    value={offerPrice}
                    onChange={(e) => setOfferPrice(e.target.value)}
                    placeholder="53,90"
                    autoComplete="off"
                  />
                </div>
                <div className="flex items-end gap-3 pb-1">
                  <Switch
                    id="offer-stock"
                    checked={offerInStock}
                    onCheckedChange={setOfferInStock}
                  />
                  <Label htmlFor="offer-stock">En stock</Label>
                </div>
                <div className="sm:col-span-2">
                  <Button
                    type="submit"
                    disabled={offerSaving || !offerShopId || !offerMatchId}
                  >
                    {offerSaving ? 'Guardando…' : 'Publicar precio'}
                  </Button>
                </div>
              </form>

              <div className="flex items-center justify-between gap-2 flex-wrap">
                <p className="text-sm font-medium">Ya cargadas</p>
                <Select value={offerStockFilter} onValueChange={setOfferStockFilter}>
                  <SelectTrigger className="w-36" aria-label="Filtrar por stock">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="in">En stock</SelectItem>
                    <SelectItem value="out">Sin stock</SelectItem>
                    <SelectItem value="all">Todas</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {manualOffersLoading ? (
                <div className="flex justify-center py-6">
                  <Spinner className="size-5" />
                </div>
              ) : manualOffers.length === 0 ? (
                <p className="text-sm text-muted-foreground">No hay ofertas en este filtro.</p>
              ) : (
                <div className="overflow-x-auto">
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
                      {manualOffers.map((offer) => (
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
                              {offer.in_stock ? (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={offerRowSaving === offer.id}
                                  onClick={() => patchManualOffer(offer.id, { in_stock: false }, 'Anuncio desactivado')}
                                >
                                  Desactivar
                                </Button>
                              ) : (
                                <Button
                                  type="button"
                                  size="sm"
                                  disabled={offerRowSaving === offer.id}
                                  onClick={() => patchManualOffer(offer.id, { in_stock: true }, 'Anuncio reactivado')}
                                >
                                  Reactivar
                                </Button>
                              )}
                              <Input
                                inputMode="decimal"
                                value={offerPriceDrafts[offer.id] ?? ''}
                                onChange={(e) => setOfferPriceDrafts((prev) => ({
                                  ...prev,
                                  [offer.id]: e.target.value,
                                }))}
                                placeholder="53,90"
                                aria-label={`Nuevo precio de ${offer.reference}`}
                                className="h-8 w-24"
                              />
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={offerRowSaving === offer.id || !(offerPriceDrafts[offer.id] || '').trim()}
                                onClick={() => patchManualOffer(
                                  offer.id,
                                  { price: offerPriceDrafts[offer.id] },
                                  'Precio actualizado',
                                )}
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
            </CardContent>
          </Card>

          {/* Estadísticas de clics */}
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <CardTitle className="text-base flex items-center gap-2">
                  <MousePointerClick className="size-4" />
                  Clics
                </CardTitle>
                <div className="flex items-center gap-2">
                  <Select
                    value={String(clickStatsDays)}
                    onValueChange={(v) => {
                      const d = parseInt(v, 10);
                      setClickStatsDays(d);
                      fetchClickStats(d);
                    }}
                  >
                    <SelectTrigger className="w-32">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="7">Últimos 7 días</SelectItem>
                      <SelectItem value="30">Últimos 30 días</SelectItem>
                      <SelectItem value="90">Últimos 90 días</SelectItem>
                      <SelectItem value="365">Último año</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => fetchClickStats(clickStatsDays)}
                    disabled={clickStatsLoading}
                  >
                    {clickStatsLoading ? 'Cargando…' : 'Actualizar'}
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {clickStatsLoading ? (
                <div className="flex justify-center py-8">
                  <Spinner className="size-5" />
                </div>
              ) : clickStats.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-8">
                  Sin datos de clics en el período seleccionado.
                </p>
              ) : (
                <div className="space-y-4">
                  {shopClickTotals.length > 0 && (
                    <div className="overflow-x-auto border-b border-border">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Tienda</TableHead>
                            <TableHead>País</TableHead>
                            <TableHead className="text-right">Clics</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {shopClickTotals.map((s) => (
                            <TableRow key={s.shop_id}>
                              <TableCell className="text-sm">{s.shop_name}</TableCell>
                              <TableCell className="font-mono text-xs">{s.country_code}</TableCell>
                              <TableCell className="text-right tabular-nums font-semibold">{s.click_count}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  )}
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Enlace</TableHead>
                        <TableHead>Tienda</TableHead>
                        <TableHead>Ítem del catálogo</TableHead>
                        <TableHead className="text-right">
                          <MousePointerClick className="size-4 inline" aria-label="Clics" />
                        </TableHead>
                        <TableHead className="text-center">En stock</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {clickStats.map((s) => (
                        <TableRow key={s.offer_id}>
                          <TableCell className="max-w-[12rem]">
                            <a
                              href={process.env.NODE_ENV === 'production' ? `/go/${s.short_code}` : `${process.env.REACT_APP_API_URL || 'http://localhost:5001/api'}/go/${s.short_code}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-sm font-mono hover:underline"
                            >
                              /go/{s.short_code}
                            </a>
                          </TableCell>
                          <TableCell className="text-sm">{s.shop_name ?? '—'}</TableCell>
                          <TableCell className="text-sm">
                            {s.catalog_item ? (
                              <span>
                                <span className="font-mono text-xs text-muted-foreground mr-1">
                                  {s.catalog_item.reference}
                                </span>
                                {s.catalog_item.model_name}
                              </span>
                            ) : (
                              '—'
                            )}
                          </TableCell>
                          <TableCell className="text-right tabular-nums font-semibold">
                            {s.click_count}
                          </TableCell>
                          <TableCell className="text-center">
                            {s.in_stock ? (
                              <Badge variant="default" className="text-xs">Sí</Badge>
                            ) : (
                              <Badge variant="outline" className="text-xs text-muted-foreground">No</Badge>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                </div>
              )}
            </CardContent>
          </Card>
          {/* Políticas públicas */}
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <CardTitle className="text-base">Textos legales (políticas)</CardTitle>
                <Button variant="outline" size="sm" onClick={fetchPolicies} disabled={policiesLoading}>
                  {policiesLoading ? 'Cargando…' : 'Actualizar'}
                </Button>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {policiesLoading ? (
                <div className="flex justify-center py-8"><Spinner className="size-5" /></div>
              ) : policies.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-8">Sin políticas.</p>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Slug</TableHead>
                        <TableHead>Título</TableHead>
                        <TableHead>Última actualización</TableHead>
                        <TableHead className="text-right">Acciones</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {policies.map((p) => (
                        <TableRow key={p.slug}>
                          <TableCell className="font-mono text-xs">{p.slug}</TableCell>
                          <TableCell className="text-sm">{p.title || '—'}</TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {p.updated_at ? new Date(p.updated_at).toLocaleString('es-ES') : '—'}
                          </TableCell>
                          <TableCell className="text-right">
                            <Button size="sm" variant="outline" onClick={() => openPolicyEdit(p)}>
                              Editar
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>

        </TabsContent>
      </Tabs>

      {/* Diálogo: editar política */}
      <Dialog open={policyDialogOpen} onOpenChange={setPolicyDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Editar política: <code className="font-mono text-sm">{policyEditSlug}</code></DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-2">
              <Label htmlFor="pol_title">Título</Label>
              <Input
                id="pol_title"
                value={policyForm.title}
                onChange={(e) => setPolicyForm((f) => ({ ...f, title: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="pol_content">Contenido (Markdown)</Label>
              <textarea
                id="pol_content"
                className="flex min-h-[200px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                value={policyForm.content_md}
                onChange={(e) => setPolicyForm((f) => ({ ...f, content_md: e.target.value }))}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPolicyDialogOpen(false)}>Cancelar</Button>
            <Button disabled={policySaving} onClick={savePolicy}>
              {policySaving ? <Spinner className="size-4 mr-2" /> : null}
              Guardar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={shopDialogOpen} onOpenChange={setShopDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{shopEditId ? 'Editar tienda' : 'Crear tienda'}</DialogTitle>
          </DialogHeader>
          <form onSubmit={saveShop} className="space-y-3 py-2">
            <div className="space-y-2">
              <Label htmlFor="shop_name">Nombre *</Label>
              <Input
                id="shop_name"
                value={shopForm.name}
                onChange={(e) => setShopForm((f) => ({ ...f, name: e.target.value }))}
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="shop_country">País (ISO) *</Label>
                <Input
                  id="shop_country"
                  maxLength={2}
                  className="uppercase"
                  value={shopForm.country_code}
                  onChange={(e) => setShopForm((f) => ({ ...f, country_code: e.target.value.toUpperCase() }))}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="shop_currency">Moneda</Label>
                <Input
                  id="shop_currency"
                  maxLength={3}
                  className="uppercase"
                  value={shopForm.currency}
                  onChange={(e) => setShopForm((f) => ({ ...f, currency: e.target.value.toUpperCase() }))}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="shop_adapter">Adaptador *</Label>
              <Input
                id="shop_adapter"
                value={shopForm.adapter_key}
                onChange={(e) => setShopForm((f) => ({ ...f, adapter_key: e.target.value }))}
                required
              />
              <p className="text-xs text-muted-foreground">
                Clave del parser en el backend. Si aún no existe, el cron ignora la tienda.
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="shop_logo">URL del logo</Label>
              <Input
                id="shop_logo"
                type="url"
                placeholder="https://..."
                value={shopForm.logo_url}
                onChange={(e) => setShopForm((f) => ({ ...f, logo_url: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="shop_site">Web</Label>
              <Input
                id="shop_site"
                type="url"
                placeholder="https://..."
                value={shopForm.site_url}
                onChange={(e) => setShopForm((f) => ({ ...f, site_url: e.target.value }))}
              />
            </div>
            <div className="flex items-center gap-2">
              <Switch
                id="shop_active"
                checked={shopForm.active}
                onCheckedChange={(checked) => setShopForm((f) => ({ ...f, active: checked }))}
              />
              <Label htmlFor="shop_active">Activa</Label>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setShopDialogOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={shopSaving}>
                {shopSaving ? <Spinner className="size-4 mr-2" /> : null}
                Guardar
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="max-w-4xl">
          <DialogHeader>
            <DialogTitle>
              {editMode === 'create'
                ? 'Nuevo ítem del catálogo'
                : editMode === 'duplicate'
                  ? 'Duplicar ítem'
                  : 'Editar ítem'}
            </DialogTitle>
          </DialogHeader>
          <Tabs value={formTab} onValueChange={setFormTab}>
            <ResponsiveTabsNav
              value={formTab}
              onValueChange={setFormTab}
              options={[
                { value: 'general', label: t('techSpecs.tabGeneral') },
                { value: 'aliases', label: t('aliases.tab') },
                { value: 'tech', label: t('techSpecs.tab') },
              ]}
              listClassName="sm:grid-cols-3"
              listAriaLabel={t('techSpecs.tabNavAria')}
              selectId="catalog-item-form-tab"
              mobileLabel={t('techSpecs.tabNavAria')}
            />
            <TabsContent value="general" className="mt-2 focus-visible:outline-none">
          <div className="grid grid-cols-1 gap-4 py-2 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>Referencia</Label>
              <Input name="reference" value={form.reference} onChange={e => setForm(f => ({ ...f, reference: e.target.value }))} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="catalog-item-ean">{t('aliases.canonicalEan')}</Label>
              <Input
                id="catalog-item-ean"
                name="ean"
                className="font-mono"
                inputMode="numeric"
                value={form.ean}
                onChange={(e) => setForm((f) => ({ ...f, ean: e.target.value }))}
              />
              <p className="text-xs text-muted-foreground">{t('aliases.canonicalEanHelp')}</p>
            </div>
            <CatalogBrandSelect
              label="Marca"
              required
              value={form.manufacturer_id}
              onChange={(manufacturer_id) => setForm((f) => ({ ...f, manufacturer_id }))}
            />
            <div className="space-y-2 sm:col-span-2">
              <Label>Nombre / modelo</Label>
              <Input value={form.model_name} onChange={e => setForm(f => ({ ...f, model_name: e.target.value }))} />
            </div>
            <div className="space-y-2">
              <Label>Tipo</Label>
              <Select
                value={form.vehicle_type || '__none__'}
                onValueChange={v => setForm(f => ({ ...f, vehicle_type: v === '__none__' ? '' : v }))}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Selecciona tipo (opcional)" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">— Sin tipo —</SelectItem>
                  {VEHICLE_TYPES.map(t => (
                    <SelectItem key={t} value={t}>{t}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <CatalogTractionSelect
              value={form.traction}
              onChange={(traction) => setForm((f) => ({ ...f, traction }))}
              id="catalog-item-traction"
            />
            <div className="space-y-2">
              <Label>Posición del motor</Label>
              <Select
                value={form.motor_position || '__none__'}
                onValueChange={v => setForm(f => ({ ...f, motor_position: v === '__none__' ? '' : v }))}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Opcional" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">— Sin especificar —</SelectItem>
                  {MOTOR_POSITION_OPTIONS.map(o => (
                    <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Año de comercialización</Label>
              <Input
                type="number"
                inputMode="numeric"
                min={1900}
                max={2100}
                placeholder="ej. 2020"
                value={form.commercial_release_year}
                onChange={e => setForm(f => ({ ...f, commercial_release_year: e.target.value }))}
              />
              <p className="text-xs text-muted-foreground">Solo el año (opcional).</p>
            </div>
            <div className="space-y-2">
              <Label>Dorsal</Label>
              <Input
                value={form.dorsal ?? ''}
                onChange={(e) => setForm((f) => ({ ...f, dorsal: e.target.value }))}
                placeholder="Opcional"
              />
            </div>
            <div className="flex items-center justify-between gap-3 rounded-lg border p-3 sm:col-span-2">
              <Label htmlFor="catalog-limited-ed" className="cursor-pointer">
                Edición limitada
              </Label>
              <Switch
                id="catalog-limited-ed"
                checked={form.limited_edition}
                onCheckedChange={(v) =>
                  setForm((f) => ({ ...f, limited_edition: v, limited_edition_total: v ? f.limited_edition_total : '' }))
                }
              />
            </div>
            {form.limited_edition && (
              <div className="space-y-2 sm:col-span-2">
                <Label>Unidades comercializadas (tirada total)</Label>
                <Input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  placeholder="ej. 500"
                  value={form.limited_edition_total}
                  onChange={(e) => setForm((f) => ({ ...f, limited_edition_total: e.target.value }))}
                />
              </div>
            )}
            <div className="space-y-2 sm:col-span-2">
              <Label>Enlace a resultados (competición real)</Label>
              <Input
                type="url"
                inputMode="url"
                placeholder="https://…"
                value={form.real_race_results_url ?? ''}
                onChange={(e) => setForm((f) => ({ ...f, real_race_results_url: e.target.value }))}
              />
              <p className="text-xs text-muted-foreground">Opcional. Página con el resultado del vehículo real en la prueba.</p>
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label>Enlace a fotos (vehículo real en pista)</Label>
              <Input
                type="url"
                inputMode="url"
                placeholder="https://…"
                value={form.real_race_photos_url ?? ''}
                onChange={(e) => setForm((f) => ({ ...f, real_race_photos_url: e.target.value }))}
              />
              <p className="text-xs text-muted-foreground">Opcional. Galería o álbum del coche real en la competición.</p>
            </div>
            <div className="flex flex-col gap-4 rounded-lg border p-3 sm:col-span-2 sm:flex-row sm:items-center sm:justify-between sm:gap-8">
              <div className="flex items-center justify-between gap-3 sm:min-w-[200px]">
                <Label htmlFor="catalog-discontinued" className="cursor-pointer">
                  Descatalogado
                </Label>
                <Switch
                  id="catalog-discontinued"
                  checked={form.discontinued}
                  onCheckedChange={(v) => setForm((f) => ({ ...f, discontinued: v }))}
                />
              </div>
              <div className="flex items-center justify-between gap-3 sm:min-w-[220px]">
                <Label htmlFor="catalog-upcoming" className="cursor-pointer">
                  Próximo lanzamiento
                </Label>
                <Switch
                  id="catalog-upcoming"
                  checked={form.upcoming_release}
                  onCheckedChange={(v) => setForm((f) => ({ ...f, upcoming_release: v }))}
                />
              </div>
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label>Imagen (opcional)</Label>
              {(newImageObjectUrl || (existingImageUrl && !clearImage)) && (
                <div className="space-y-1">
                  <p className="text-xs text-muted-foreground">
                    {newImageObjectUrl ? 'Vista previa (sustituirá la actual al guardar)' : 'Imagen actual'}
                  </p>
                  <img
                    src={newImageObjectUrl || cachedStorageImageUrl(existingImageUrl)}
                    alt=""
                    className="max-h-36 w-auto max-w-full rounded-md border object-contain bg-muted/30"
                  />
                </div>
              )}
              {clearImage && !newImageObjectUrl && (
                <p className="text-xs text-muted-foreground">
                  La imagen actual se eliminará al guardar. Puedes cancelar o elegir otra foto.
                </p>
              )}
              <Input
                type="file"
                accept={CATALOG_IMAGE_ACCEPT}
                onChange={e => {
                  setImageFile(e.target.files?.[0] || null);
                  setClearImage(false);
                }}
              />
              {editMode === 'edit' && existingImageUrl && (
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={clearImage}
                      onChange={(e) => {
                        setClearImage(e.target.checked);
                        if (e.target.checked) setImageFile(null);
                      }}
                    />
                    Quitar imagen actual
                  </label>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={imageDeleting || !!imageFile}
                    onClick={removeExistingImageNow}
                  >
                    {imageDeleting ? 'Eliminando…' : 'Eliminar ahora'}
                  </Button>
                </div>
              )}
            </div>
          </div>
            </TabsContent>
            <TabsContent value="aliases" className="mt-2 focus-visible:outline-none">
              <CatalogAliasesFields
                aliases={form.aliases}
                setAliases={(next) => {
                  if (typeof next === 'function') {
                    setForm((f) => ({ ...f, aliases: next(f.aliases || []) }));
                  } else {
                    setForm((f) => ({ ...f, aliases: next }));
                  }
                }}
              />
            </TabsContent>
            <TabsContent value="tech" className="mt-2 focus-visible:outline-none">
              <CatalogTechSpecsFields form={form} setForm={setForm} />
            </TabsContent>
          </Tabs>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditOpen(false)}>Cancelar</Button>
            <Button onClick={saveItem} disabled={formSaving}>
              {formSaving ? 'Guardando…' : 'Guardar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteId} onOpenChange={() => setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Eliminar ítem del catálogo?</AlertDialogTitle>
            <AlertDialogDescription>Esta acción no se puede deshacer.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete}>Eliminar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={brandDialogOpen} onOpenChange={setBrandDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{brandEditId ? 'Editar marca' : 'Nueva marca'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label>Nombre</Label>
              <Input
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                placeholder="Ej. Scalextric"
              />
            </div>
            <div className="space-y-2">
              <Label>Prefijo de referencia (opcional)</Label>
              <Input
                value={brandReferencePrefix}
                onChange={(e) => setBrandReferencePrefix(e.target.value)}
                placeholder="Ej. AV — para enlazar referencias solo numéricas al catálogo"
                className="font-mono"
              />
              <p className="text-xs text-muted-foreground">
                Letra inicial y hasta 24 caracteres alfanuméricos. Si un usuario introduce «52802» y el catálogo tiene
                «AV52802», se concatena este prefijo al intentar enlazar automáticamente.
              </p>
            </div>
            <div className="space-y-2">
              <Label>Logo (opcional)</Label>
              {(brandLogoPreviewUrl || (brandExistingLogo && !brandClearLogo)) && (
                <img
                  src={brandLogoPreviewUrl || cachedStorageImageUrl(brandExistingLogo)}
                  alt=""
                  className="max-h-24 w-auto rounded border object-contain bg-muted/30"
                />
              )}
              <Input
                type="file"
                accept={CATALOG_IMAGE_ACCEPT}
                onChange={(e) => {
                  setBrandLogoFile(e.target.files?.[0] || null);
                  setBrandClearLogo(false);
                }}
              />
              {brandEditId && brandExistingLogo && (
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={brandClearLogo}
                    onChange={(e) => {
                      setBrandClearLogo(e.target.checked);
                      if (e.target.checked) setBrandLogoFile(null);
                    }}
                  />
                  Quitar logo actual
                </label>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setBrandDialogOpen(false)}>
              Cancelar
            </Button>
            <Button type="button" onClick={saveBrand} disabled={brandSaving}>
              {brandSaving ? 'Guardando…' : 'Guardar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteBrandId} onOpenChange={() => setDeleteBrandId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Eliminar esta marca?</AlertDialogTitle>
            <AlertDialogDescription>
              Solo se puede si no hay ítems ni solicitudes de alta que la usen.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDeleteBrand}>Eliminar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export default AdminSlotCatalog;
