import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  BarChart3,
  Building2,
  CalendarClock,
  Car,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Flag,
  GitCompare,
  Globe,
  LayoutList,
  Search,
  Star,
  Tag,
  Timer,
  Trophy,
  Users,
  Zap,
} from 'lucide-react';
import api from '../lib/axios';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Textarea } from '../components/ui/textarea';
import { Switch } from '../components/ui/switch';
import { Badge } from '../components/ui/badge';
import { Alert, AlertDescription } from '../components/ui/alert';
import { Spinner } from '../components/ui/spinner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../components/ui/tooltip';
import { publicVehicleImageSrc } from '../utils/publicVehicleImageSrc';
import { toIntlLocale } from '../i18n/localeUtils';
import { parseDateKey, resolveSections, vehicleTitle } from '../components/pilot-profile/pilotProfileUi';

const BIO_MAX = 500;

/** Orden y agrupación de las secciones en la pantalla de ajustes. */
export const SECTION_ROWS = [
  { key: 'stats', icon: BarChart3 },
  { key: 'collection', icon: Car },
  { key: 'brands', icon: Tag },
  { key: 'upcoming_competitions', icon: CalendarClock },
  { key: 'best_times', icon: Flag },
  { key: 'voltage', icon: Zap, parent: 'best_times' },
  { key: 'palmares', icon: Trophy },
  { key: 'participated', icon: Users },
  { key: 'organized', icon: LayoutList },
  { key: 'clubs', icon: Building2 },
  { key: 'compare', icon: GitCompare },
];

function profileToForm(data) {
  return {
    enabled: Boolean(data?.enabled),
    slug: data?.slug || '',
    display_name: data?.display_name || '',
    bio: data?.bio || '',
    location: data?.location || '',
    sections: resolveSections(data?.sections),
    vehicles_default_visible: data?.vehicles_default_visible !== false,
    vehicles_default_show_timings: data?.vehicles_default_show_timings !== false,
    featured_vehicle_id: data?.featured_vehicle_id || null,
    hidden_competition_ids: Array.isArray(data?.hidden_competition_ids) ? data.hidden_competition_ids : [],
  };
}

function vehicleKey(v) {
  return `${v.visible ? 1 : 0}${v.show_timings ? 1 : 0}`;
}

/** Ajustes por vehículo que cambiaron respecto a lo guardado. */
export function changedVehicleSettings(current, saved) {
  const savedById = new Map((saved || []).map((v) => [v.id, v]));
  return (current || [])
    .filter((v) => {
      const prev = savedById.get(v.id);
      return !prev || vehicleKey(prev) !== vehicleKey(v);
    })
    .map((v) => ({ vehicle_id: v.id, visible: v.visible, show_timings: v.visible && v.show_timings }));
}

function ToggleRow({ id, icon: Icon, title, hint, checked, onChange, disabled, nested }) {
  return (
    <div className={`flex items-start justify-between gap-4 py-3 ${nested ? 'pl-8' : ''}`}>
      <div className="flex min-w-0 items-start gap-3">
        {Icon ? (
          <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
            <Icon className="size-4" aria-hidden />
          </div>
        ) : null}
        <div className="min-w-0">
          <Label htmlFor={id} className="cursor-pointer font-medium">
            {title}
          </Label>
          {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
        </div>
      </div>
      <Switch id={id} checked={checked} onCheckedChange={(v) => onChange(Boolean(v))} disabled={disabled} />
    </div>
  );
}

const PublicProfileSettings = () => {
  const { t, i18n } = useTranslation('profile');
  const intlLocale = toIntlLocale(i18n.language);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  const [form, setForm] = useState(() => profileToForm(null));
  const [savedForm, setSavedForm] = useState(() => profileToForm(null));
  const [vehicles, setVehicles] = useState([]);
  const [savedVehicles, setSavedVehicles] = useState([]);
  const [competitions, setCompetitions] = useState([]);
  const [garageQuery, setGarageQuery] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [profileRes, vehiclesRes, compRes] = await Promise.all([
        api.get('/pilot-profile'),
        api.get('/pilot-profile/vehicles'),
        api.get('/pilot-profile/competitions'),
      ]);
      const next = profileToForm(profileRes.data);
      setForm(next);
      setSavedForm(next);
      const list = Array.isArray(vehiclesRes.data?.vehicles) ? vehiclesRes.data.vehicles : [];
      setVehicles(list);
      setSavedVehicles(list);
      setCompetitions(Array.isArray(compRes.data?.competitions) ? compRes.data.competitions : []);
    } catch (err) {
      setError(err.response?.data?.error || t('pilot.loadError'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    load();
  }, [load]);

  const vehicleChanges = useMemo(() => changedVehicleSettings(vehicles, savedVehicles), [vehicles, savedVehicles]);
  const dirty = useMemo(
    () => JSON.stringify(form) !== JSON.stringify(savedForm) || vehicleChanges.length > 0,
    [form, savedForm, vehicleChanges],
  );

  const filteredVehicles = useMemo(() => {
    const q = garageQuery.trim().toLowerCase();
    if (!q) return vehicles;
    return vehicles.filter((v) => `${v.manufacturer || ''} ${v.model || ''} ${v.type || ''}`.toLowerCase().includes(q));
  }, [vehicles, garageQuery]);

  const visibleCount = vehicles.filter((v) => v.visible).length;
  const timingsCount = vehicles.filter((v) => v.visible && v.show_timings).length;
  const hiddenComps = new Set(form.hidden_competition_ids);
  const publicUrl =
    form.slug.trim() && typeof window !== 'undefined'
      ? `${window.location.origin}/piloto/${encodeURIComponent(form.slug.trim())}`
      : null;

  const setField = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));
  const setSection = (key, value) =>
    setForm((prev) => ({ ...prev, sections: { ...prev.sections, [key]: value } }));

  const updateVehicles = (predicate, patch) => {
    setVehicles((prev) =>
      prev.map((v) => {
        if (!predicate(v)) return v;
        const next = { ...v, ...patch };
        if (!next.visible) next.show_timings = false;
        return next;
      }),
    );
    if (patch.visible === false) {
      setForm((prev) => {
        const featured = vehicles.find((v) => v.id === prev.featured_vehicle_id);
        return featured && predicate(featured) ? { ...prev, featured_vehicle_id: null } : prev;
      });
    }
  };

  const toggleCompetition = (id, show) => {
    setForm((prev) => {
      const set = new Set(prev.hidden_competition_ids);
      if (show) set.delete(id);
      else set.add(id);
      return { ...prev, hidden_competition_ids: [...set] };
    });
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      if (vehicleChanges.length > 0) {
        await api.put('/pilot-profile/vehicles', { vehicles: vehicleChanges });
      }
      const { data } = await api.patch('/pilot-profile', {
        enabled: form.enabled,
        slug: form.slug.trim() || null,
        display_name: form.display_name.trim() || null,
        bio: form.bio.trim() || null,
        location: form.location.trim() || null,
        sections: form.sections,
        vehicles_default_visible: form.vehicles_default_visible,
        vehicles_default_show_timings: form.vehicles_default_show_timings,
        featured_vehicle_id: form.featured_vehicle_id,
        hidden_competition_ids: form.hidden_competition_ids,
      });
      const next = profileToForm(data);
      setForm(next);
      setSavedForm(next);
      setSavedVehicles(vehicles);
      setSuccess(t('publicProfile.saved'));
      setTimeout(() => setSuccess(null), 4000);
    } catch (err) {
      setError(err.response?.data?.error || t('pilot.saveError'));
    } finally {
      setSaving(false);
    }
  };

  const discard = () => {
    setForm(savedForm);
    setVehicles(savedVehicles);
  };

  const copyUrl = async () => {
    if (!publicUrl) return;
    try {
      await navigator.clipboard.writeText(publicUrl);
      setSuccess(t('pilot.copied'));
      setTimeout(() => setSuccess(null), 3000);
    } catch {
      setError(t('pilot.copyFailed'));
    }
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-16 text-sm text-muted-foreground">
        <Spinner className="size-4" />
        {t('pilot.loading')}
      </div>
    );
  }

  return (
    <TooltipProvider>
      <div className="space-y-6 pb-24">
        <div className="space-y-3">
          <Button asChild variant="ghost" size="sm" className="-ml-2">
            <Link to="/profile">
              <ArrowLeft className="mr-1 size-4" aria-hidden />
              {t('publicProfile.back')}
            </Link>
          </Button>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
                <Globe className="size-6" aria-hidden />
                {t('publicProfile.title')}
                <Badge variant={savedForm.enabled ? 'default' : 'secondary'}>
                  {savedForm.enabled ? t('publicProfile.status.on') : t('publicProfile.status.off')}
                </Badge>
              </h1>
              <p className="text-muted-foreground">{t('publicProfile.lead')}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" onClick={copyUrl} disabled={!publicUrl || !savedForm.enabled}>
                <Copy className="mr-2 size-4" aria-hidden />
                {t('pilot.copyPublic')}
              </Button>
              {savedForm.enabled && savedForm.slug ? (
                <Button asChild size="sm" variant="secondary">
                  <a href={`/piloto/${encodeURIComponent(savedForm.slug)}`} target="_blank" rel="noreferrer">
                    <ExternalLink className="mr-2 size-4" aria-hidden />
                    {t('publicProfile.general.view')}
                  </a>
                </Button>
              ) : (
                <Button type="button" size="sm" variant="secondary" disabled>
                  <ExternalLink className="mr-2 size-4" aria-hidden />
                  {t('publicProfile.general.view')}
                </Button>
              )}
            </div>
          </div>
        </div>

        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        {success ? (
          <Alert>
            <AlertDescription>{success}</AlertDescription>
          </Alert>
        ) : null}

        <Tabs defaultValue="general" className="w-full">
          <TabsList className="grid h-auto w-full max-w-xl grid-cols-2 sm:grid-cols-4">
            <TabsTrigger value="general">{t('publicProfile.tabs.general')}</TabsTrigger>
            <TabsTrigger value="sections">{t('publicProfile.tabs.sections')}</TabsTrigger>
            <TabsTrigger value="garage">
              {t('publicProfile.tabs.garage')}
              <Badge variant="secondary" className="ml-1.5 px-1.5 py-0 text-[10px]">
                {visibleCount}/{vehicles.length}
              </Badge>
            </TabsTrigger>
            <TabsTrigger value="competitions">{t('publicProfile.tabs.competitions')}</TabsTrigger>
          </TabsList>

          <TabsContent value="general" className="mt-6">
            <Card>
              <CardHeader>
                <CardTitle>{t('publicProfile.general.title')}</CardTitle>
                <CardDescription>{t('publicProfile.general.description')}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                <div className="flex items-center justify-between gap-4 rounded-lg border p-4">
                  <div>
                    <Label htmlFor="pp-enabled" className="cursor-pointer font-medium">
                      {t('pilot.showPublic')}
                    </Label>
                    <p className="text-xs text-muted-foreground">{t('pilot.description')}</p>
                  </div>
                  <Switch id="pp-enabled" checked={form.enabled} onCheckedChange={(v) => setField('enabled', Boolean(v))} />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="pp-slug">{t('pilot.slug')}</Label>
                    <Input
                      id="pp-slug"
                      placeholder={t('pilot.slugPlaceholder')}
                      value={form.slug}
                      onChange={(e) => setField('slug', e.target.value)}
                    />
                    <p className="text-xs text-muted-foreground">
                      {t('pilot.slugHint')}{' '}
                      <code className="rounded bg-muted px-1">/piloto/{form.slug.trim() || t('pilot.slugFallback')}</code>
                    </p>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="pp-display">{t('pilot.displayName')}</Label>
                    <Input
                      id="pp-display"
                      placeholder={t('pilot.displayPlaceholder')}
                      value={form.display_name}
                      onChange={(e) => setField('display_name', e.target.value)}
                      maxLength={120}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="pp-location">{t('publicProfile.general.location')}</Label>
                    <Input
                      id="pp-location"
                      placeholder={t('publicProfile.general.locationPlaceholder')}
                      value={form.location}
                      onChange={(e) => setField('location', e.target.value)}
                      maxLength={80}
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="pp-bio">{t('publicProfile.general.bio')}</Label>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {t('publicProfile.general.bioCount', { count: form.bio.length, max: BIO_MAX })}
                    </span>
                  </div>
                  <Textarea
                    id="pp-bio"
                    rows={4}
                    placeholder={t('publicProfile.general.bioPlaceholder')}
                    value={form.bio}
                    onChange={(e) => setField('bio', e.target.value.slice(0, BIO_MAX))}
                  />
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="sections" className="mt-6">
            <Card>
              <CardHeader>
                <CardTitle>{t('publicProfile.sections.title')}</CardTitle>
                <CardDescription>{t('publicProfile.sections.description')}</CardDescription>
              </CardHeader>
              <CardContent className="divide-y">
                {SECTION_ROWS.map((row) => (
                  <ToggleRow
                    key={row.key}
                    id={`pp-section-${row.key}`}
                    icon={row.icon}
                    nested={Boolean(row.parent)}
                    title={t(`publicProfile.sections.${row.key}`)}
                    hint={t(`publicProfile.sections.${row.key}Hint`)}
                    checked={form.sections[row.key] && (!row.parent || form.sections[row.parent])}
                    disabled={row.parent ? !form.sections[row.parent] : false}
                    onChange={(v) => setSection(row.key, v)}
                  />
                ))}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="garage" className="mt-6 space-y-4">
            <Card>
              <CardHeader>
                <CardTitle>{t('publicProfile.garage.title')}</CardTitle>
                <CardDescription>
                  {t('publicProfile.garage.description')}{' '}
                  {t('publicProfile.garage.summary', {
                    visible: visibleCount,
                    total: vehicles.length,
                    timings: timingsCount,
                  })}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="rounded-lg border bg-muted/30 px-4">
                  <p className="pt-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {t('publicProfile.garage.defaults')}
                  </p>
                  <ToggleRow
                    id="pp-default-visible"
                    title={t('publicProfile.garage.defaultVisible')}
                    checked={form.vehicles_default_visible}
                    onChange={(v) => setField('vehicles_default_visible', v)}
                  />
                  <ToggleRow
                    id="pp-default-timings"
                    title={t('publicProfile.garage.defaultTimings')}
                    checked={form.vehicles_default_visible && form.vehicles_default_show_timings}
                    disabled={!form.vehicles_default_visible}
                    onChange={(v) => setField('vehicles_default_show_timings', v)}
                  />
                </div>

                {vehicles.length === 0 ? (
                  <p className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
                    {t('publicProfile.garage.empty')}
                  </p>
                ) : (
                  <>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div className="relative sm:w-72">
                        <Search
                          className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                          aria-hidden
                        />
                        <Input
                          value={garageQuery}
                          onChange={(e) => setGarageQuery(e.target.value)}
                          placeholder={t('publicProfile.garage.search')}
                          aria-label={t('publicProfile.garage.search')}
                          className="pl-8"
                        />
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button type="button" size="sm" variant="outline" onClick={() => updateVehicles(() => true, { visible: true })}>
                          <Eye className="mr-1.5 size-4" aria-hidden />
                          {t('publicProfile.garage.showAll')}
                        </Button>
                        <Button type="button" size="sm" variant="outline" onClick={() => updateVehicles(() => true, { visible: false })}>
                          <EyeOff className="mr-1.5 size-4" aria-hidden />
                          {t('publicProfile.garage.hideAll')}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => updateVehicles((v) => v.visible, { show_timings: timingsCount < visibleCount })}
                        >
                          <Timer className="mr-1.5 size-4" aria-hidden />
                          {timingsCount < visibleCount
                            ? t('publicProfile.garage.showAllTimes')
                            : t('publicProfile.garage.hideAllTimes')}
                        </Button>
                      </div>
                    </div>

                    {filteredVehicles.length === 0 ? (
                      <p className="py-6 text-center text-sm text-muted-foreground">{t('publicProfile.garage.noMatch')}</p>
                    ) : (
                      <ul className="divide-y rounded-lg border">
                        {filteredVehicles.map((v) => {
                          const title = vehicleTitle(v);
                          const src = publicVehicleImageSrc(v.image);
                          const isFeatured = form.featured_vehicle_id === v.id;
                          return (
                            <li
                              key={v.id}
                              className={`flex flex-wrap items-center gap-3 p-3 sm:flex-nowrap ${v.visible ? '' : 'bg-muted/40'}`}
                              data-testid={`pp-vehicle-${v.id}`}
                            >
                              <div className="relative size-14 shrink-0 overflow-hidden rounded-md bg-muted">
                                {src ? (
                                  <img
                                    src={src}
                                    alt=""
                                    className={`absolute inset-0 size-full object-cover ${v.visible ? '' : 'opacity-40 grayscale'}`}
                                    loading="lazy"
                                  />
                                ) : (
                                  <Car className="absolute left-1/2 top-1/2 size-5 -translate-x-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden />
                                )}
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className={`truncate font-medium ${v.visible ? '' : 'text-muted-foreground'}`}>{title}</p>
                                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                                  {v.type ? <Badge variant="secondary" className="font-normal">{v.type}</Badge> : null}
                                  <span>{t('publicProfile.garage.timingsCount', { count: v.timings_count || 0 })}</span>
                                  {isFeatured ? (
                                    <Badge className="gap-1">
                                      <Star className="size-3 fill-current" aria-hidden />
                                      {t('publicProfile.garage.featured')}
                                    </Badge>
                                  ) : null}
                                </div>
                              </div>
                              <div className="flex items-center gap-4">
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <Button
                                      type="button"
                                      size="icon"
                                      variant={isFeatured ? 'default' : 'ghost'}
                                      className="size-8"
                                      disabled={!v.visible}
                                      aria-pressed={isFeatured}
                                      aria-label={`${t('publicProfile.garage.feature')}: ${title}`}
                                      onClick={() => setField('featured_vehicle_id', isFeatured ? null : v.id)}
                                    >
                                      <Star className={`size-4 ${isFeatured ? 'fill-current' : ''}`} aria-hidden />
                                    </Button>
                                  </TooltipTrigger>
                                  <TooltipContent>{t('publicProfile.garage.feature')}</TooltipContent>
                                </Tooltip>
                                <div className="flex flex-col items-center gap-1">
                                  <Switch
                                    id={`pp-v-visible-${v.id}`}
                                    checked={v.visible}
                                    onCheckedChange={(c) => updateVehicles((x) => x.id === v.id, { visible: Boolean(c) })}
                                    aria-label={`${t('publicProfile.garage.visible')}: ${title}`}
                                  />
                                  <span className="text-[10px] text-muted-foreground">{t('publicProfile.garage.visible')}</span>
                                </div>
                                <div className="flex flex-col items-center gap-1">
                                  <Switch
                                    id={`pp-v-timings-${v.id}`}
                                    checked={v.visible && v.show_timings}
                                    disabled={!v.visible}
                                    onCheckedChange={(c) => updateVehicles((x) => x.id === v.id, { show_timings: Boolean(c) })}
                                    aria-label={`${t('publicProfile.garage.timings')}: ${title}`}
                                  />
                                  <span className="text-[10px] text-muted-foreground">{t('publicProfile.garage.timings')}</span>
                                </div>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="competitions" className="mt-6">
            <Card>
              <CardHeader>
                <CardTitle>{t('publicProfile.competitions.title')}</CardTitle>
                <CardDescription>{t('publicProfile.competitions.description')}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {!form.sections.upcoming_competitions ? (
                  <Alert>
                    <AlertDescription>{t('publicProfile.competitions.sectionOff')}</AlertDescription>
                  </Alert>
                ) : null}
                {competitions.length === 0 ? (
                  <p className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
                    {t('publicProfile.competitions.empty')}
                  </p>
                ) : (
                  <ul className="divide-y rounded-lg border">
                    {competitions.map((c) => {
                      const date = parseDateKey(c.event_date);
                      const shown = !hiddenComps.has(c.id);
                      return (
                        <li key={c.id} className="flex items-center justify-between gap-4 p-3">
                          <div className="min-w-0">
                            <p className={`truncate font-medium ${shown ? '' : 'text-muted-foreground'}`}>{c.name}</p>
                            <p className="text-xs text-muted-foreground">
                              {date
                                ? date.toLocaleDateString(intlLocale, { day: 'numeric', month: 'long', year: 'numeric' })
                                : '—'}
                              {c.circuit_name ? ` · ${c.circuit_name}` : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <Label htmlFor={`pp-comp-${c.id}`} className="text-xs text-muted-foreground">
                              {t('publicProfile.competitions.show')}
                            </Label>
                            <Switch
                              id={`pp-comp-${c.id}`}
                              checked={shown}
                              onCheckedChange={(v) => toggleCompetition(c.id, Boolean(v))}
                              aria-label={`${t('publicProfile.competitions.show')}: ${c.name}`}
                            />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>

        <div
          className={`fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 backdrop-blur transition-transform ${
            dirty ? 'translate-y-0' : 'translate-y-full'
          }`}
          aria-hidden={!dirty}
        >
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
            <p className="text-sm text-muted-foreground">{t('publicProfile.unsaved')}</p>
            <div className="flex gap-2">
              <Button type="button" variant="ghost" onClick={discard} disabled={saving || !dirty}>
                {t('publicProfile.discard')}
              </Button>
              <Button type="button" onClick={save} disabled={saving || !dirty}>
                {saving ? <Spinner className="mr-2 size-4" /> : null}
                {saving ? t('publicProfile.saving') : t('publicProfile.save')}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </TooltipProvider>
  );
};

export default PublicProfileSettings;
