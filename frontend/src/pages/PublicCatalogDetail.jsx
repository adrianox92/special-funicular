import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import api from '../lib/axios';
import { useAuth } from '../context/AuthContext';
import PublicCatalogShell from '../components/PublicCatalogShell';
import CatalogThirdPartyNotice from '../components/CatalogThirdPartyNotice';
import { Badge } from '../components/ui/badge';
import { Card, CardContent } from '../components/ui/card';
import { Spinner } from '../components/ui/spinner';
import { Alert, AlertDescription } from '../components/ui/alert';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import { catalogSlugify } from '../utils/catalogSlug';
import { CATALOG_IMAGE_ACCEPT } from '../constants/catalogImageAccept';
import { labelMotorPosition, MOTOR_POSITION_OPTIONS } from '../data/motorPosition';
import { VEHICLE_TYPES } from '../data/vehicleTypes';
import {
  applyCatalogItemPageSeo,
  buildCatalogItemImageAlt,
  clearCatalogItemPageSeo,
} from '../utils/catalogItemSeo';
import { ChevronRight, Heart, PencilLine, Plus, Star, Users } from 'lucide-react';
import CatalogTechSpecsFields from '../components/CatalogTechSpecsFields';
import {
  appendTechSpecsToFormData,
  techSpecFormFromRow,
  validateTechSpecForm,
} from '../data/catalogTechSpecs';
import StoreListingsSection from '../components/StoreListingsSection';
import CatalogPriceWatchButton from '../components/CatalogPriceWatchButton';
import CatalogSimilarVehicles from '../components/CatalogSimilarVehicles';
import { Switch } from '../components/ui/switch';
import { toast } from 'sonner';
import CatalogBrandSelect from '../components/CatalogBrandSelect';
import CatalogTractionSelect from '../components/CatalogTractionSelect';
import CatalogPrevNext from '../components/CatalogPrevNext';
import CatalogDatasheet from '../components/CatalogDatasheet';
import CatalogItemPhoto from '../components/CatalogItemPhoto';
import { buildCatalogDatasheet, pickDatasheetHighlights } from '../utils/catalogDatasheet';
import { useLocale } from '../hooks/useLocale';
import { localizePath } from '../i18n/localeUtils';
import { buildLoginPath, withIntent } from '../utils/authReturnUrl';
import { cachedStorageImageUrl, rewritePublicCatalogMediaUrls } from '../utils/cachedStorageImageUrl';

function readItemBootstrap(expectedId) {
  if (typeof window === 'undefined' || !expectedId) return null;
  const boot = window.__PUBLIC_CATALOG_BOOTSTRAP__;
  if (boot?.kind !== 'item' || !boot.item || String(boot.item.id) !== String(expectedId)) {
    return null;
  }
  return boot.item;
}

function formatRatingAvg(avg, intlLocale) {
  if (avg == null || avg === '') return null;
  const n = Number(avg);
  if (!Number.isFinite(n)) return null;
  return n.toLocaleString(intlLocale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

export default function PublicCatalogDetail({ catalogItemId, catalogSlug } = {}) {
  const params = useParams();
  const id = catalogItemId ?? params.id;
  const slugParam = catalogSlug ?? params.slug;
  const { user } = useAuth();
  const { t } = useTranslation('catalog');
  const { locale, intlLocale, formatDate, formatNumber } = useLocale();
  const location = useLocation();
  const navigate = useNavigate();
  const garageCtaRef = useRef(null);
  const ratingCardRef = useRef(null);
  const [item, setItem] = useState(() => readItemBootstrap(catalogItemId ?? params.id));
  const [loading, setLoading] = useState(() => item == null);
  const [error, setError] = useState(null);
  const [myRating, setMyRating] = useState(null);
  const [myRatingLoading, setMyRatingLoading] = useState(false);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [suggestSaving, setSuggestSaving] = useState(false);
  const [suggestForm, setSuggestForm] = useState({});
  const [suggestImage, setSuggestImage] = useState(null);
  const [matchedOfferIds, setMatchedOfferIds] = useState([]);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.__PUBLIC_CATALOG_BOOTSTRAP__?.kind === 'item') {
      window.__PUBLIC_CATALOG_BOOTSTRAP__ = undefined;
    }
  }, []);

  const loadItem = useCallback(async () => {
    const { data } = await api.get(`/public/catalog/items/${encodeURIComponent(id)}`);
    setItem(rewritePublicCatalogMediaUrls(data));
    setSuggestForm({
      manufacturer_id: data.manufacturer_id ?? '',
      model_name: data.model_name ?? '',
      vehicle_type: data.vehicle_type ?? '',
      traction: data.traction ?? '',
      motor_position: data.motor_position ?? '',
      commercial_release_year:
        data.commercial_release_year != null ? String(data.commercial_release_year) : '',
      dorsal: data.dorsal ?? '',
      limited_edition: Boolean(data.limited_edition),
      limited_edition_total:
        data.limited_edition_total != null ? String(data.limited_edition_total) : '',
      discontinued: Boolean(data.discontinued),
      upcoming_release: Boolean(data.upcoming_release),
      real_race_results_url: data.real_race_results_url != null ? String(data.real_race_results_url) : '',
      real_race_photos_url: data.real_race_photos_url != null ? String(data.real_race_photos_url) : '',
      ...techSpecFormFromRow(data),
    });
  }, [id]);

  const itemRef = useRef(item);
  itemRef.current = item;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const current = itemRef.current;
      if (!current || String(current.id) !== String(id)) {
        setLoading(true);
      }
      setError(null);
      try {
        await loadItem();
      } catch (err) {
        if (!cancelled) {
          setError(err.response?.data?.error || err.message || t('detail.loadError'));
          setItem(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id, loadItem, t]);

  useEffect(() => {
    if (!user || !id) {
      setMyRating(null);
      return;
    }
    let cancelled = false;
    (async () => {
      setMyRatingLoading(true);
      try {
        const { data } = await api.get(`/catalog/items/${encodeURIComponent(id)}/rating/mine`);
        if (!cancelled) setMyRating(data.rating ?? null);
      } catch {
        if (!cancelled) setMyRating(null);
      } finally {
        if (!cancelled) setMyRatingLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user, id]);

  useLayoutEffect(() => {
    if (!item?.id || String(item.id) !== String(id)) return;
    applyCatalogItemPageSeo(item);
    return () => {
      clearCatalogItemPageSeo();
    };
  }, [item, id, locale]);

  useEffect(() => {
    setMatchedOfferIds([]);
  }, [id]);

  const catalogListHref = localizePath(locale, '/catalogo');
  const homeHref = locale === 'es' ? '/' : `/${locale}`;

  const goAuth = (intent) =>
    buildLoginPath({
      register: true,
      returnUrl: withIntent(location.pathname, location.search, intent),
    });
  const postAuthIntent = new URLSearchParams(location.search).get('intent');
  const garageHighlight =
    postAuthIntent === 'addToGarage' || postAuthIntent === 'watch' ? ' ring-2 ring-primary ring-offset-2 ring-offset-background' : '';

  useEffect(() => {
    const intent = new URLSearchParams(location.search).get('intent');
    if (!user || !intent) return;
    const target = intent === 'rate' ? ratingCardRef.current : garageCtaRef.current;
    if (target?.scrollIntoView) {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [user, location.search, item]);

  const submitRating = async (value) => {
    if (!user) return;
    try {
      await api.put(`/catalog/items/${encodeURIComponent(id)}/rating`, { rating: value });
      setMyRating(value);
      const { data } = await api.get(`/public/catalog/items/${encodeURIComponent(id)}`);
      setItem(rewritePublicCatalogMediaUrls(data));
      toast.success(t('detail.ratingSaved'));
    } catch (e) {
      toast.error(e.response?.data?.error || t('detail.ratingSaveError'));
    }
  };

  const clearRating = async () => {
    if (!user) return;
    try {
      await api.delete(`/catalog/items/${encodeURIComponent(id)}/rating`);
      setMyRating(null);
      const { data } = await api.get(`/public/catalog/items/${encodeURIComponent(id)}`);
      setItem(rewritePublicCatalogMediaUrls(data));
      toast.success(t('detail.ratingCleared'));
    } catch (e) {
      toast.error(e.response?.data?.error || t('detail.ratingClearError'));
    }
  };

  const submitSuggest = async (e) => {
    e.preventDefault();
    if (!user) return;
    if (!suggestForm.manufacturer_id?.trim()) {
      toast.error(t('detail.suggestBrandRequired'));
      return;
    }
    const invalidSpec = validateTechSpecForm(suggestForm);
    if (invalidSpec) {
      toast.error(
        t('techSpecs.invalidNumber', { field: t(`techSpecs.fields.${invalidSpec}`) }),
      );
      return;
    }
    setSuggestSaving(true);
    try {
      const fd = new FormData();
      fd.append('manufacturer_id', suggestForm.manufacturer_id ?? '');
      fd.append('model_name', suggestForm.model_name ?? '');
      if (suggestForm.vehicle_type) fd.append('vehicle_type', suggestForm.vehicle_type);
      fd.append('traction', suggestForm.traction ?? '');
      fd.append('motor_position', suggestForm.motor_position ?? '');
      if (suggestForm.commercial_release_year) {
        fd.append('commercial_release_year', suggestForm.commercial_release_year);
      }
      fd.append('discontinued', suggestForm.discontinued ? 'true' : 'false');
      fd.append('upcoming_release', suggestForm.upcoming_release ? 'true' : 'false');
      fd.append('dorsal', suggestForm.dorsal ?? '');
      fd.append('limited_edition', suggestForm.limited_edition ? 'true' : 'false');
      fd.append(
        'limited_edition_total',
        suggestForm.limited_edition && String(suggestForm.limited_edition_total ?? '').trim() !== ''
          ? String(suggestForm.limited_edition_total).trim()
          : '',
      );
      fd.append('real_race_results_url', suggestForm.real_race_results_url?.trim() ?? '');
      fd.append('real_race_photos_url', suggestForm.real_race_photos_url?.trim() ?? '');
      appendTechSpecsToFormData(fd, suggestForm);
      if (suggestImage) fd.append('image', suggestImage);
      await api.post(`/catalog/items/${encodeURIComponent(id)}/change-requests`, fd);
      toast.success(t('detail.suggestSent'));
      setSuggestOpen(false);
      setSuggestImage(null);
    } catch (err) {
      toast.error(err.response?.data?.error || err.message || t('detail.suggestSendError'));
    } finally {
      setSuggestSaving(false);
    }
  };

  if (loading) {
    return (
      <PublicCatalogShell>
        <div className="flex justify-center items-center min-h-[50vh]">
          <Spinner className="size-8" />
        </div>
      </PublicCatalogShell>
    );
  }

  if (error || !item) {
    return (
      <PublicCatalogShell>
        <div className="max-w-2xl mx-auto px-4 py-16">
          <Alert variant="destructive">
            <AlertDescription>{error || t('detail.notFound')}</AlertDescription>
          </Alert>
          <p className="mt-4 text-center">
            <Link to={localizePath(locale, '/catalogo')} className="text-primary underline">
              {t('detail.backToCatalog')}
            </Link>
          </p>
        </div>
      </PublicCatalogShell>
    );
  }

  const canonicalSlug = catalogSlugify(item.model_name || item.reference);
  if (slugParam !== canonicalSlug) {
    return <Navigate to={localizePath(locale, `/catalogo/${id}/${canonicalSlug}`)} replace />;
  }

  const ratingAvgStr = formatRatingAvg(item.rating_avg, intlLocale);
  const ratingCount = Number(item.rating_count) || 0;
  const imageAlt = buildCatalogItemImageAlt(item, locale);
  const registeredUserCount = Number(item.registered_user_count) || 0;
  const collectionBlurb =
    registeredUserCount === 1
      ? t('detail.collectionOne')
      : t('detail.collectionMany', { count: registeredUserCount });
  const datasheet = buildCatalogDatasheet(item, t, { formatNumber });
  const highlights = pickDatasheetHighlights(datasheet);
  const dorsal = item.dorsal != null ? String(item.dorsal).trim() : '';
  const badges = [
    item.upcoming_release && t('detail.fieldUpcoming'),
    item.discontinued && t('detail.fieldDiscontinued'),
    item.limited_edition && t('detail.fieldLimited'),
    item.vehicle_type && t(`values.vehicleTypes.${item.vehicle_type}`, { defaultValue: item.vehicle_type }),
    item.spec_scale,
    item.commercial_release_year,
    dorsal && `${t('detail.dorsal')} ${dorsal}`,
  ].filter(Boolean);

  return (
    <PublicCatalogShell hasMobileBar>
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 md:py-8 space-y-8">
        <nav
          className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground"
          aria-label={t('detail.breadcrumbAria')}
        >
          <Link to={homeHref} className="hover:text-foreground transition-colors">
            {t('detail.home')}
          </Link>
          <ChevronRight className="size-4 shrink-0 opacity-60" />
          <Link to={catalogListHref} className="hover:text-foreground transition-colors">
            {t('detail.catalog')}
          </Link>
          <ChevronRight className="size-4 shrink-0 opacity-60" />
          <Link
            to={`${catalogListHref}?manufacturer=${encodeURIComponent(item.manufacturer)}`}
            className="text-foreground font-medium truncate max-w-[12rem] sm:max-w-none hover:underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
          >
            {item.manufacturer}
          </Link>
          <ChevronRight className="size-4 shrink-0 opacity-60 hidden sm:inline" />
          <span className="text-foreground font-medium truncate max-w-[14rem] sm:max-w-md">
            {item.model_name}
          </span>
        </nav>

        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[1.25fr_1fr] lg:gap-10">
          <CatalogItemPhoto
            key={item.id}
            src={item.image_url ? cachedStorageImageUrl(item.image_url) : ''}
            alt={imageAlt}
            title={item.model_name || item.reference}
          />

          <div className="min-w-0 space-y-5">
            <header className="space-y-2">
              <p className="text-sm text-muted-foreground">
                {item.manufacturer} · <span className="font-mono">{item.reference}</span>
              </p>
              <h1 className="text-3xl font-bold tracking-tight break-words">{item.model_name}</h1>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                {ratingAvgStr != null ? (
                  <span className="inline-flex items-center gap-1">
                    <Star className="size-4 fill-amber-400 text-amber-500" aria-hidden />
                    <span className="font-medium text-foreground">{ratingAvgStr}</span>
                    <span>{t('detail.ratingCount', { count: ratingCount })}</span>
                  </span>
                ) : (
                  <span>{t('detail.noRatings')}</span>
                )}
                {registeredUserCount > 0 ? (
                  <span className="inline-flex items-center gap-1">
                    <Users className="size-4 shrink-0" aria-hidden />
                    {collectionBlurb}
                  </span>
                ) : null}
              </div>
            </header>

            {badges.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {badges.map((label) => (
                  <Badge key={label} variant="secondary">{label}</Badge>
                ))}
              </div>
            ) : null}

            {highlights.length > 0 ? (
              <dl className="grid grid-cols-2 gap-x-6 border-t border-border">
                {highlights.map((row) => (
                  <div key={row.key} className="min-w-0 border-b border-border py-2.5">
                    <dt className="text-xs text-muted-foreground">{row.label}</dt>
                    <dd className="break-words font-medium">{row.value}</dd>
                  </div>
                ))}
              </dl>
            ) : null}

            <div
              ref={garageCtaRef}
              id="catalog-add-to-garage"
              className={`fixed inset-x-0 bottom-0 z-30 flex gap-2 border-t border-border bg-card p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:static md:z-auto md:rounded-md md:border-0 md:bg-transparent md:p-0${garageHighlight}`}
            >
              <Button className="min-w-0 flex-1" asChild>
                <Link
                  to={
                    user
                      ? `/vehicles/new?catalogItemId=${encodeURIComponent(item.id)}`
                      : goAuth('addToGarage')
                  }
                >
                  <Plus aria-hidden />
                  <span className="truncate">{t('detail.addToGarage')}</span>
                </Link>
              </Button>
              {user ? (
                <CatalogPriceWatchButton
                  className="min-w-0 flex-1"
                  catalogItemId={item.id}
                  onMatchedOffers={setMatchedOfferIds}
                />
              ) : (
                <Button variant="outline" className="min-w-0 flex-1" asChild>
                  <Link to={goAuth('watch')}>
                    <Heart aria-hidden />
                    <span className="truncate">{t('detail.lookingFor')}</span>
                  </Link>
                </Button>
              )}
            </div>
            {!user ? (
              <p className="text-xs text-muted-foreground">{t('guest.addBody')}</p>
            ) : null}
          </div>
        </div>

        <CatalogDatasheet
          item={item}
          groups={datasheet}
          updatedLabel={item.updated_at ? formatDate(item.updated_at, { dateStyle: 'medium' }) : null}
        />

        <StoreListingsSection catalogItemId={item.id} highlightOfferIds={matchedOfferIds} />

        <Card ref={ratingCardRef} id="catalog-rating">
          <CardContent className="flex flex-wrap items-center justify-between gap-4 p-4 sm:px-6">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h2 className="text-base font-semibold tracking-tight">{t('detail.yourRating')}</h2>
              {user && myRatingLoading ? (
                <Spinner className="size-5" />
              ) : (
                <>
                  <div className="flex gap-1" role="group" aria-label={t('detail.ratingGroupAria')}>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        className={`rounded p-1 transition-colors ${
                          myRating != null && n <= myRating
                            ? 'text-amber-500'
                            : 'text-muted-foreground hover:text-amber-400'
                        }`}
                        onClick={() => {
                          if (!user) {
                            navigate(goAuth('rate'));
                            return;
                          }
                          submitRating(n);
                        }}
                        aria-label={t('detail.starsAria', { count: n })}
                      >
                        <Star
                          className={`size-8 ${myRating != null && n <= myRating ? 'fill-current' : ''}`}
                        />
                      </button>
                    ))}
                  </div>
                  {user && myRating != null && (
                    <Button type="button" variant="ghost" size="sm" onClick={clearRating}>
                      {t('detail.clearRating')}
                    </Button>
                  )}
                  {!user && (
                    <p className="w-full text-xs text-muted-foreground">{t('guest.rateRedirectHint')}</p>
                  )}
                </>
              )}
            </div>
            {user ? (
              <Button type="button" variant="ghost" size="sm" onClick={() => setSuggestOpen(true)}>
                <PencilLine aria-hidden />
                {t('detail.suggestCorrection')}
              </Button>
            ) : (
              <Button variant="ghost" size="sm" asChild>
                <Link to={goAuth()}>
                  <PencilLine aria-hidden />
                  {t('detail.suggestCorrection')}
                </Link>
              </Button>
            )}
          </CardContent>
        </Card>

        <CatalogSimilarVehicles items={item.similar} />

        <CatalogPrevNext neighbors={item.neighbors} />
        <CatalogThirdPartyNotice />
      </div>

      <Dialog open={suggestOpen} onOpenChange={setSuggestOpen}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t('detail.suggestTitle')}</DialogTitle>
          </DialogHeader>
          <form onSubmit={submitSuggest} className="space-y-3 py-2">
            <CatalogBrandSelect
              label={t('detail.fieldBrand')}
              required
              value={suggestForm.manufacturer_id ?? ''}
              onChange={(manufacturer_id) =>
                setSuggestForm((f) => ({ ...f, manufacturer_id }))
              }
            />
            <div className="space-y-2">
              <Label>{t('detail.fieldName')}</Label>
              <Input
                value={suggestForm.model_name ?? ''}
                onChange={(e) => setSuggestForm((f) => ({ ...f, model_name: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label>{t('detail.fieldType')}</Label>
              <Select
                value={suggestForm.vehicle_type || '__none__'}
                onValueChange={(v) =>
                  setSuggestForm((f) => ({ ...f, vehicle_type: v === '__none__' ? '' : v }))
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder={t('detail.optional')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">{t('detail.noType')}</SelectItem>
                  {VEHICLE_TYPES.map((typeName) => (
                    <SelectItem key={typeName} value={typeName}>
                      {t(`values.vehicleTypes.${typeName}`, { defaultValue: typeName })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <CatalogTractionSelect
              value={suggestForm.traction ?? ''}
              onChange={(traction) => setSuggestForm((f) => ({ ...f, traction }))}
              id="suggest-catalog-traction"
            />
            <div className="space-y-2">
              <Label>{t('detail.fieldMotor')}</Label>
              <Select
                value={suggestForm.motor_position || '__none__'}
                onValueChange={(v) =>
                  setSuggestForm((f) => ({ ...f, motor_position: v === '__none__' ? '' : v }))
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder={t('detail.optional')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">{t('detail.unspecified')}</SelectItem>
                  {MOTOR_POSITION_OPTIONS.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {labelMotorPosition(o.value, t)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>{t('detail.fieldYear')}</Label>
              <Input
                type="number"
                min={1900}
                max={2100}
                value={suggestForm.commercial_release_year ?? ''}
                onChange={(e) =>
                  setSuggestForm((f) => ({ ...f, commercial_release_year: e.target.value }))
                }
              />
            </div>
            <div className="space-y-2">
              <Label>{t('detail.fieldDorsal')}</Label>
              <Input
                value={suggestForm.dorsal ?? ''}
                onChange={(e) => setSuggestForm((f) => ({ ...f, dorsal: e.target.value }))}
              />
            </div>
            <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
              <Label htmlFor="suggest-limited" className="cursor-pointer">
                {t('detail.fieldLimited')}
              </Label>
              <Switch
                id="suggest-limited"
                checked={!!suggestForm.limited_edition}
                onCheckedChange={(v) =>
                  setSuggestForm((f) => ({
                    ...f,
                    limited_edition: v,
                    limited_edition_total: v ? f.limited_edition_total : '',
                  }))
                }
              />
            </div>
            {suggestForm.limited_edition && (
              <div className="space-y-2">
                <Label>{t('detail.limitedTotalUnits')}</Label>
                <Input
                  type="number"
                  min={1}
                  value={suggestForm.limited_edition_total ?? ''}
                  onChange={(e) =>
                    setSuggestForm((f) => ({ ...f, limited_edition_total: e.target.value }))
                  }
                />
              </div>
            )}
            <div className="space-y-2">
              <Label>{t('detail.raceResultsUrl')}</Label>
              <Input
                type="url"
                inputMode="url"
                placeholder="https://…"
                value={suggestForm.real_race_results_url ?? ''}
                onChange={(e) =>
                  setSuggestForm((f) => ({ ...f, real_race_results_url: e.target.value }))
                }
              />
            </div>
            <div className="space-y-2">
              <Label>{t('detail.racePhotosUrl')}</Label>
              <Input
                type="url"
                inputMode="url"
                placeholder="https://…"
                value={suggestForm.real_race_photos_url ?? ''}
                onChange={(e) =>
                  setSuggestForm((f) => ({ ...f, real_race_photos_url: e.target.value }))
                }
              />
            </div>
            <div className="flex flex-col gap-3 rounded-lg border p-3">
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="suggest-discontinued" className="cursor-pointer">
                  {t('detail.fieldDiscontinued')}
                </Label>
                <Switch
                  id="suggest-discontinued"
                  checked={!!suggestForm.discontinued}
                  onCheckedChange={(v) => setSuggestForm((f) => ({ ...f, discontinued: v }))}
                />
              </div>
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="suggest-upcoming" className="cursor-pointer">
                  {t('detail.fieldUpcoming')}
                </Label>
                <Switch
                  id="suggest-upcoming"
                  checked={!!suggestForm.upcoming_release}
                  onCheckedChange={(v) => setSuggestForm((f) => ({ ...f, upcoming_release: v }))}
                />
              </div>
            </div>
            <div className="space-y-1 pt-2">
              <p className="text-sm font-medium">{t('techSpecs.title')}</p>
              <CatalogTechSpecsFields
                form={suggestForm}
                setForm={setSuggestForm}
                idPrefix="suggest-catalog-tech"
              />
            </div>
            <div className="space-y-2">
              <Label>{t('detail.optionalImage')}</Label>
              <Input
                type="file"
                accept={CATALOG_IMAGE_ACCEPT}
                onChange={(e) => setSuggestImage(e.target.files?.[0] || null)}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setSuggestOpen(false)}>
                {t('detail.cancel')}
              </Button>
              <Button type="submit" disabled={suggestSaving}>
                {suggestSaving ? t('detail.sending') : t('detail.send')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </PublicCatalogShell>
  );
}
