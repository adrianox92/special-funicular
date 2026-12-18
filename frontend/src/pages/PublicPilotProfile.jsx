import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Trophy,
  Users,
  Flag,
  Car,
  Zap,
  GitCompare,
  Search,
  MapPin,
  CalendarDays,
  Share2,
  Medal,
  Timer,
  Star,
  Building2,
  CalendarClock,
  Check,
} from 'lucide-react';
import api from '../lib/axios';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Alert, AlertDescription } from '../components/ui/alert';
import { Spinner } from '../components/ui/spinner';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Avatar, AvatarFallback } from '../components/ui/avatar';
import { Separator } from '../components/ui/separator';
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui/table';
import Footer from '../components/Footer';
import { formatDate } from '../utils/formatUtils';
import { publicVehicleImageSrc } from '../utils/publicVehicleImageSrc';
import { BRAND } from '../utils/documentTitle';
import { useLocale } from '../hooks/useLocale';
import { localizePath, toIntlLocale } from '../i18n/localeUtils';
import CatalogTechSpecsSection from '../components/CatalogTechSpecsSection';
import {
  initialsFromName,
  parseDateKey,
  resolveSections,
  vehicleTitle,
} from '../components/pilot-profile/pilotProfileUi';

const ALL_TYPES = '__all__';
const BRANDS_PREVIEW = 6;

export function filterPublicVehicles(vehicles, query, typeFilter) {
  const q = String(query || '').trim().toLowerCase();
  const type = typeFilter && typeFilter !== ALL_TYPES ? typeFilter : '';
  return (vehicles || []).filter((v) => {
    if (type && String(v.type || '') !== type) return false;
    if (!q) return true;
    const hay = `${v.manufacturer || ''} ${v.model || ''} ${v.type || ''}`.toLowerCase();
    return hay.includes(q);
  });
}

export function brandCountsFromVehicles(vehicles) {
  const counts = new Map();
  for (const v of vehicles || []) {
    const name = String(v.manufacturer || '').trim();
    if (!name) continue;
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/** Mejor vuelta destacada por coche (la más rápida entre los circuitos que tenga). */
function vehicleHighlight(vehicle, bestTimes) {
  if (vehicle.show_timings === false) return null;
  if (Array.isArray(vehicle.best_laps) && vehicle.best_laps.length > 0) return vehicle.best_laps[0];
  let best = null;
  for (const row of bestTimes || []) {
    if (row?.vehicle_id !== vehicle.id) continue;
    if (!best || Number(row.best_lap_seconds) < Number(best.best_lap_seconds)) best = row;
  }
  return best;
}

function StatTile({ icon: Icon, label, value, accent }) {
  return (
    <Card className="overflow-hidden">
      <CardContent className="flex items-center gap-3 p-4">
        <div
          className={`flex size-10 shrink-0 items-center justify-center rounded-lg ${accent || 'bg-primary/10 text-primary'}`}
          aria-hidden
        >
          <Icon className="size-5" />
        </div>
        <div className="min-w-0">
          <p className="text-2xl font-bold leading-none tabular-nums">{value}</p>
          <p className="mt-1 truncate text-xs text-muted-foreground">{label}</p>
        </div>
      </CardContent>
    </Card>
  );
}

function SectionHeading({ id, icon: Icon, title, description, action }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h2 id={id} className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          {Icon ? <Icon className="size-5 text-muted-foreground" aria-hidden /> : null}
          {title}
        </h2>
        {description ? <p className="mt-1 text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

function EmptyState({ children }) {
  return (
    <p className="rounded-xl border border-dashed bg-card px-4 py-8 text-center text-sm text-muted-foreground">
      {children}
    </p>
  );
}

function PublicVehicleCard({ vehicle, highlight, featured, onOpen, t }) {
  const title = vehicleTitle(vehicle);
  const src = publicVehicleImageSrc(vehicle.image);

  return (
    <article className="group h-full overflow-hidden rounded-xl border bg-card text-card-foreground shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md">
      <button
        type="button"
        onClick={onOpen}
        className="block w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={t('pilot.openVehicle', { name: title })}
      >
        <div className="relative aspect-[4/3] overflow-hidden bg-muted">
          {src ? (
            <img
              src={src}
              alt={title}
              className="absolute inset-0 size-full object-cover transition-transform duration-300 group-hover:scale-105"
              loading="lazy"
            />
          ) : (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-muted-foreground">
              <Car className="size-8 opacity-50" aria-hidden />
              <span className="text-xs">{t('pilot.noImage')}</span>
            </div>
          )}
          {featured ? (
            <Badge className="absolute left-2 top-2 gap-1 shadow">
              <Star className="size-3 fill-current" aria-hidden />
              {t('pilot.featured')}
            </Badge>
          ) : null}
          {highlight?.best_lap_time ? (
            <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-md bg-background/90 px-2 py-0.5 font-mono text-xs font-semibold shadow-sm backdrop-blur">
              <Timer className="size-3" aria-hidden />
              {highlight.best_lap_time}
            </span>
          ) : null}
        </div>
        <div className="space-y-1.5 p-3">
          {vehicle.manufacturer ? (
            <p className="truncate text-xs text-muted-foreground">{vehicle.manufacturer}</p>
          ) : null}
          <h3 className="line-clamp-2 font-semibold leading-snug">{vehicle.model}</h3>
          <div className="flex flex-wrap items-center gap-1.5">
            {vehicle.type ? (
              <Badge variant="secondary" className="font-normal">
                {vehicle.type}
              </Badge>
            ) : null}
          </div>
          {highlight?.circuit_name ? (
            <p className="flex items-start gap-1.5 pt-0.5 text-xs text-muted-foreground">
              <Flag className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              <span>{t('pilot.circuitBest', { circuit: highlight.circuit_name })}</span>
            </p>
          ) : null}
        </div>
      </button>
    </article>
  );
}

function VehicleDialog({ vehicle, onOpenChange, t }) {
  const open = Boolean(vehicle);
  const title = vehicle ? vehicleTitle(vehicle) : '';
  const src = vehicle ? publicVehicleImageSrc(vehicle.image) : null;
  const laps = vehicle?.best_laps || [];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        {vehicle ? (
          <>
            <DialogHeader>
              <DialogTitle>{title}</DialogTitle>
              <DialogDescription>{t('pilot.vehicleDetail')}</DialogDescription>
            </DialogHeader>
            {src ? (
              <div className="relative aspect-[16/9] overflow-hidden rounded-lg bg-muted">
                <img src={src} alt={title} className="absolute inset-0 size-full object-cover" />
              </div>
            ) : null}
            <div className="space-y-3">
              <h4 className="flex items-center gap-2 text-sm font-semibold">
                <Timer className="size-4" aria-hidden />
                {t('pilot.vehicleBestLaps')}
              </h4>
              {vehicle.show_timings === false ? (
                <p className="text-sm text-muted-foreground">{t('pilot.vehicleTimesHidden')}</p>
              ) : laps.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('pilot.vehicleNoLaps')}</p>
              ) : (
                <ul className="divide-y rounded-md border">
                  {laps.map((lap) => (
                    <li key={lap.circuit_name} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                      <span className="font-medium">{lap.circuit_name}</span>
                      <span className="flex items-center gap-3">
                        {lap.timing_date ? (
                          <span className="text-xs text-muted-foreground">{formatDate(lap.timing_date)}</span>
                        ) : null}
                        <span className="font-mono font-semibold">{lap.best_lap_time}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <CatalogTechSpecsSection item={vehicle} embedded />
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function DateTile({ dateKey, intlLocale, t }) {
  const date = parseDateKey(dateKey);
  if (!date) {
    return (
      <div className="flex size-14 shrink-0 flex-col items-center justify-center rounded-lg border bg-muted/50 text-muted-foreground">
        <CalendarClock className="size-5" aria-hidden />
        <span className="sr-only">{t('pilot.dateTbd')}</span>
      </div>
    );
  }
  return (
    <div className="flex size-14 shrink-0 flex-col items-center justify-center rounded-lg border bg-primary/5">
      <span className="text-[10px] font-semibold uppercase tracking-wide text-primary">
        {date.toLocaleDateString(intlLocale, { month: 'short' })}
      </span>
      <span className="text-xl font-bold leading-none tabular-nums">{date.getDate()}</span>
    </div>
  );
}

function UpcomingCompetitionCard({ item, intlLocale, t }) {
  const roleLabel =
    item.role === 'waitlist'
      ? t('pilot.roleWaitlist')
      : item.role === 'signup'
        ? t('pilot.roleSignup')
        : t('pilot.roleParticipant');
  const date = parseDateKey(item.event_date);
  const body = (
    <Card className="h-full transition-shadow hover:shadow-md">
      <CardContent className="flex gap-3 p-4">
        <DateTile dateKey={item.event_date} intlLocale={intlLocale} t={t} />
        <div className="min-w-0 space-y-1">
          <p className="truncate font-semibold leading-snug">{item.name}</p>
          <p className="truncate text-xs text-muted-foreground">
            {date
              ? date.toLocaleDateString(intlLocale, { weekday: 'long', day: 'numeric', month: 'long' })
              : t('pilot.dateTbd')}
            {item.event_start_time ? ` · ${String(item.event_start_time).slice(0, 5)}` : ''}
          </p>
          {item.circuit_name ? (
            <p className="flex items-center gap-1 truncate text-xs text-muted-foreground">
              <Flag className="size-3 shrink-0" aria-hidden />
              {item.circuit_name}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-1.5 pt-1">
            {String(item.status).toLowerCase() === 'running' ? (
              <Badge className="bg-green-600 text-white hover:bg-green-600/90">{t('pilot.running')}</Badge>
            ) : null}
            <Badge variant={item.role === 'participant' ? 'secondary' : 'outline'}>{roleLabel}</Badge>
            {item.vehicle_label ? (
              <Badge variant="outline" className="max-w-full truncate font-normal">
                {t('pilot.withVehicle', { vehicle: item.vehicle_label })}
              </Badge>
            ) : null}
          </div>
        </div>
      </CardContent>
    </Card>
  );
  return item.public_slug ? (
    <Link to={`/competitions/status/${item.public_slug}`} className="block h-full rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      {body}
    </Link>
  ) : (
    body
  );
}

const PublicPilotProfile = () => {
  const { slug } = useParams();
  const { t } = useTranslation('public');
  const { locale } = useLocale();
  const intlLocale = toIntlLocale(locale);
  const homeHref = localizePath(locale, '/');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [compareSlug, setCompareSlug] = useState('');
  const [compareData, setCompareData] = useState(null);
  const [compareLoading, setCompareLoading] = useState(false);
  const [compareError, setCompareError] = useState(null);
  const [collectionQuery, setCollectionQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState(ALL_TYPES);
  const [openVehicle, setOpenVehicle] = useState(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const { data: res } = await api.get(`/public/pilot/${encodeURIComponent(slug)}`);
        if (!cancelled) setData(res);
      } catch (err) {
        if (!cancelled) {
          setError(err.response?.data?.error || err.message || t('pilot.loadError'));
          setData(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    if (slug) load();
    return () => {
      cancelled = true;
    };
  }, [slug, t]);

  const sections = useMemo(() => resolveSections(data?.sections), [data?.sections]);
  const vehicles = useMemo(() => data?.vehicles || [], [data?.vehicles]);
  const types = useMemo(() => {
    const set = new Set();
    for (const v of vehicles) {
      if (v.type) set.add(v.type);
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [vehicles]);

  const visibleVehicles = useMemo(
    () => filterPublicVehicles(vehicles, collectionQuery, typeFilter),
    [vehicles, collectionQuery, typeFilter],
  );

  const brands = useMemo(() => brandCountsFromVehicles(vehicles), [vehicles]);

  const runCompare = async () => {
    const other = compareSlug.trim();
    if (!other || !slug) return;
    setCompareLoading(true);
    setCompareError(null);
    try {
      const { data: res } = await api.get(
        `/public/pilot/${encodeURIComponent(slug)}/compare/${encodeURIComponent(other)}`,
      );
      setCompareData(res);
    } catch (err) {
      setCompareData(null);
      setCompareError(err.response?.data?.error || t('pilot.loadError'));
    } finally {
      setCompareLoading(false);
    }
  };

  const shareProfile = async () => {
    const url = typeof window !== 'undefined' ? window.location.href : '';
    try {
      if (navigator.share) {
        await navigator.share({ title: data?.display_name || slug, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      /* el usuario canceló o el navegador no lo permite */
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col">
        <div className="flex flex-1 items-center justify-center">
          <Spinner className="size-8" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex min-h-screen flex-col">
        <div className="mx-auto max-w-2xl flex-1 px-4 py-16">
          <Alert variant="destructive">
            <AlertDescription>{error || t('pilot.notFound')}</AlertDescription>
          </Alert>
        </div>
        <Footer />
      </div>
    );
  }

  const title = data.display_name?.trim() || t('pilot.title');
  const palmares = data.palmares || [];
  const organized = data.competitions_organized || [];
  const participated = data.competitions_participated || [];
  const bestTimes = data.best_times_by_circuit || [];
  const upcoming = data.upcoming_competitions || [];
  const clubs = data.clubs || [];
  const summary = data.palmares_summary || {
    total: palmares.length,
    wins: palmares.filter((row) => row.position === 1).length,
    podiums: palmares.filter((row) => row.position >= 1 && row.position <= 3).length,
  };
  const vehiclesCount = data.vehicles_count ?? vehicles.length;
  const extraBrands = Math.max(0, brands.length - BRANDS_PREVIEW);
  const featured = data.featured_vehicle_id
    ? vehicles.find((v) => v.id === data.featured_vehicle_id) || null
    : null;
  const featuredSrc = featured ? publicVehicleImageSrc(featured.image) : null;

  const jumpLinks = [
    { href: '#upcoming', label: t('pilot.upcoming'), show: sections.upcoming_competitions },
    { href: '#collection', label: t('pilot.collection'), show: sections.collection },
    { href: '#palmares', label: t('pilot.palmares'), show: sections.palmares && palmares.length > 0 },
    { href: '#best-times', label: t('pilot.bestTimes'), show: sections.best_times },
    { href: '#organized', label: t('pilot.organized'), show: sections.organized && organized.length > 0 },
    { href: '#participated', label: t('pilot.participated'), show: sections.participated && participated.length > 0 },
    { href: '#compare', label: t('pilot.compareTitle'), show: sections.compare },
  ].filter((item) => item.show);

  const showSidebar = (sections.brands && brands.length > 0) || jumpLinks.length > 1;

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="border-b bg-card/60">
        <div className="mx-auto flex h-14 w-full max-w-7xl items-center px-4 sm:px-6 lg:px-8">
          <Link to={homeHref} className="font-semibold text-foreground hover:opacity-90">
            {BRAND}
          </Link>
        </div>
      </header>

      {/* Cabecera */}
      <section className="relative overflow-hidden border-b">
        <div className="absolute inset-0 bg-gradient-to-br from-primary/15 via-background to-background" aria-hidden />
        {featuredSrc ? (
          <div className="absolute inset-y-0 right-0 hidden w-1/2 md:block" aria-hidden>
            <img src={featuredSrc} alt="" className="size-full object-cover opacity-40" />
            <div className="absolute inset-0 bg-gradient-to-r from-background via-background/70 to-transparent" />
          </div>
        ) : null}
        <div className="relative mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
            <Avatar className="size-20 border-4 border-background shadow-md sm:size-24">
              <AvatarFallback className="bg-primary text-2xl font-bold text-primary-foreground">
                {initialsFromName(title)}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{title}</h1>
                <Badge variant="outline" className="font-mono font-normal">
                  @{data.slug}
                </Badge>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                <span>{t('pilot.title')}</span>
                {data.location ? (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="size-3.5" aria-hidden />
                    {data.location}
                  </span>
                ) : null}
                {data.member_since ? (
                  <span className="inline-flex items-center gap-1">
                    <CalendarDays className="size-3.5" aria-hidden />
                    {t('pilot.memberSince', {
                      date: new Date(data.member_since).toLocaleDateString(intlLocale, {
                        month: 'long',
                        year: 'numeric',
                      }),
                    })}
                  </span>
                ) : null}
              </div>
              {data.bio ? (
                <p className="max-w-2xl whitespace-pre-line text-sm leading-relaxed text-foreground/90">{data.bio}</p>
              ) : null}
              {sections.clubs && clubs.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5 pt-1" aria-label={t('pilot.clubs')}>
                  <Building2 className="size-4 text-muted-foreground" aria-hidden />
                  {clubs.map((club) => (
                    <Link key={club.id} to={`/club/${club.slug}`}>
                      <Badge variant="secondary" className="hover:bg-secondary/70">
                        {club.name}
                      </Badge>
                    </Link>
                  ))}
                </div>
              ) : null}
            </div>
            <div className="flex gap-2 sm:self-start">
              <Button type="button" variant="outline" size="sm" onClick={shareProfile}>
                {copied ? <Check className="mr-2 size-4" aria-hidden /> : <Share2 className="mr-2 size-4" aria-hidden />}
                {copied ? t('pilot.linkCopied') : t('pilot.share')}
              </Button>
              {sections.compare ? (
                <Button asChild size="sm">
                  <a href="#compare">
                    <GitCompare className="mr-2 size-4" aria-hidden />
                    {t('pilot.compareButton')}
                  </a>
                </Button>
              ) : null}
            </div>
          </div>

          {sections.stats ? (
            <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              <StatTile icon={Car} label={t('pilot.statVehicles')} value={vehiclesCount} />
              <StatTile icon={Flag} label={t('pilot.statCircuits')} value={bestTimes.length} />
              <StatTile
                icon={Trophy}
                label={t('pilot.statWins')}
                value={summary.wins}
                accent="bg-amber-500/15 text-amber-600 dark:text-amber-400"
              />
              <StatTile
                icon={Medal}
                label={t('pilot.statPodiums')}
                value={summary.podiums}
                accent="bg-sky-500/15 text-sky-600 dark:text-sky-400"
              />
              {sections.upcoming_competitions ? (
                <StatTile
                  icon={CalendarClock}
                  label={t('pilot.statUpcoming')}
                  value={upcoming.length}
                  accent="bg-green-500/15 text-green-600 dark:text-green-400"
                />
              ) : (
                <StatTile icon={Users} label={t('pilot.statParticipated')} value={participated.length} />
              )}
            </div>
          ) : null}
        </div>
      </section>

      <div className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
        <div className={showSidebar ? 'grid gap-8 lg:grid-cols-[15rem_minmax(0,1fr)] lg:items-start' : ''}>
          {showSidebar ? (
            <aside className="order-last space-y-4 lg:order-none lg:sticky lg:top-4">
              {jumpLinks.length > 1 ? (
                <nav aria-label={t('pilot.onThisPage')} className="hidden lg:block">
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {t('pilot.onThisPage')}
                  </p>
                  <ul className="space-y-1 text-sm">
                    {jumpLinks.map((item) => (
                      <li key={item.href}>
                        <a
                          href={item.href}
                          className="block rounded-md px-2 py-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                          {item.label}
                        </a>
                      </li>
                    ))}
                  </ul>
                </nav>
              ) : null}
              {sections.brands && brands.length > 0 ? (
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-base">{t('pilot.brands')}</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2.5">
                    {brands.slice(0, BRANDS_PREVIEW).map((brand) => (
                      <div key={brand.name} className="space-y-1">
                        <div className="flex items-center justify-between gap-3 text-sm">
                          <span className="truncate">{brand.name}</span>
                          <span className="font-medium tabular-nums">{brand.count}</span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                          <div
                            className="h-full rounded-full bg-primary/70"
                            style={{ width: `${Math.round((brand.count / brands[0].count) * 100)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                    {extraBrands > 0 ? (
                      <p className="pt-1 text-xs text-muted-foreground">
                        {t('pilot.moreBrands', { count: extraBrands })}
                      </p>
                    ) : null}
                  </CardContent>
                </Card>
              ) : null}
            </aside>
          ) : null}

          <div className="min-w-0 space-y-12">
            {sections.upcoming_competitions ? (
              <section id="upcoming" className="scroll-mt-4 space-y-4" aria-labelledby="upcoming-heading">
                <SectionHeading
                  id="upcoming-heading"
                  icon={CalendarClock}
                  title={t('pilot.upcoming')}
                  description={t('pilot.upcomingHint')}
                />
                {upcoming.length === 0 ? (
                  <EmptyState>{t('pilot.upcomingEmpty')}</EmptyState>
                ) : (
                  <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {upcoming.map((item) => (
                      <li key={item.id}>
                        <UpcomingCompetitionCard item={item} intlLocale={intlLocale} t={t} />
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ) : null}

            {sections.collection ? (
              <section id="collection" className="scroll-mt-4 space-y-4" aria-labelledby="collection-heading">
                <SectionHeading
                  id="collection-heading"
                  title={t('pilot.collection')}
                  description={
                    <>
                      {t('pilot.collectionCount', { count: vehicles.length })}
                      {vehicles.length > 0 ? ` · ${t('pilot.vehiclesHint')}` : null}
                    </>
                  }
                  action={
                    vehicles.length > 0 ? (
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                        <div className="relative sm:w-64">
                          <Search
                            className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                            aria-hidden
                          />
                          <Input
                            value={collectionQuery}
                            onChange={(e) => setCollectionQuery(e.target.value)}
                            placeholder={t('pilot.collectionSearch')}
                            aria-label={t('pilot.collectionSearch')}
                            className="pl-8"
                          />
                        </div>
                        {types.length > 1 ? (
                          <Select value={typeFilter} onValueChange={setTypeFilter}>
                            <SelectTrigger className="sm:w-44" aria-label={t('pilot.allTypes')}>
                              <SelectValue placeholder={t('pilot.allTypes')} />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value={ALL_TYPES}>{t('pilot.allTypes')}</SelectItem>
                              {types.map((type) => (
                                <SelectItem key={type} value={type}>
                                  {type}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : null}
                      </div>
                    ) : null
                  }
                />

                {vehicles.length === 0 ? (
                  <EmptyState>{t('pilot.collectionEmpty')}</EmptyState>
                ) : visibleVehicles.length === 0 ? (
                  <EmptyState>{t('pilot.collectionNoMatch')}</EmptyState>
                ) : (
                  <ul className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4">
                    {visibleVehicles.map((v) => (
                      <li key={v.id}>
                        <PublicVehicleCard
                          vehicle={v}
                          highlight={vehicleHighlight(v, bestTimes)}
                          featured={featured?.id === v.id}
                          onOpen={() => setOpenVehicle(v)}
                          t={t}
                        />
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ) : null}

            {sections.palmares && palmares.length > 0 ? (
              <section id="palmares" className="scroll-mt-4">
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-lg">
                      <Trophy className="size-5 text-amber-500" />
                      {t('pilot.palmares')}
                    </CardTitle>
                    <CardDescription>{t('pilot.palmaresHint')}</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="overflow-x-auto rounded-md border">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>{t('pilot.position')}</TableHead>
                            <TableHead>{t('pilot.competition')}</TableHead>
                            <TableHead>{t('pilot.circuit')}</TableHead>
                            <TableHead>{t('pilot.points')}</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {palmares.map((row) => (
                            <TableRow key={row.competition_id}>
                              <TableCell>
                                <Badge
                                  variant={row.position === 1 ? 'default' : 'secondary'}
                                  className={row.position === 1 ? 'bg-amber-500 text-white hover:bg-amber-500/90' : ''}
                                >
                                  {row.position}/{row.total_participants}
                                </Badge>
                              </TableCell>
                              <TableCell className="font-medium">
                                {row.public_slug ? (
                                  <Link
                                    to={`/competitions/status/${row.public_slug}`}
                                    className="text-primary underline-offset-4 hover:underline"
                                  >
                                    {row.competition_name}
                                  </Link>
                                ) : (
                                  row.competition_name
                                )}
                              </TableCell>
                              <TableCell className="text-sm text-muted-foreground">{row.circuit_name || '—'}</TableCell>
                              <TableCell>{row.points != null ? row.points : '—'}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  </CardContent>
                </Card>
              </section>
            ) : null}

            {sections.best_times ? (
              <section id="best-times" className="scroll-mt-4">
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-lg">
                      <Flag className="size-5" />
                      {t('pilot.bestTimes')}
                    </CardTitle>
                    <CardDescription>{t('pilot.bestTimesHintVisible')}</CardDescription>
                  </CardHeader>
                  <CardContent>
                    {bestTimes.length ? (
                      <div className="overflow-x-auto rounded-md border">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>{t('pilot.circuit')}</TableHead>
                              <TableHead>{t('pilot.bestLap')}</TableHead>
                              <TableHead>{t('pilot.vehicle')}</TableHead>
                              <TableHead>{t('pilot.date')}</TableHead>
                              <TableHead>{t('pilot.mode')}</TableHead>
                              {sections.voltage ? <TableHead>{t('pilot.voltage')}</TableHead> : null}
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {bestTimes.map((row, i) => (
                              <TableRow key={`${row.circuit_id || row.circuit_name}-${i}`}>
                                <TableCell className="font-medium">{row.circuit_name}</TableCell>
                                <TableCell className="font-mono font-semibold">{row.best_lap_time}</TableCell>
                                <TableCell className="text-sm">
                                  {row.vehicle_manufacturer} {row.vehicle_model}
                                </TableCell>
                                <TableCell className="text-sm text-muted-foreground">
                                  {row.timing_date ? formatDate(row.timing_date) : '—'}
                                </TableCell>
                                <TableCell>
                                  {row.session_type ? (
                                    <Badge variant="outline">
                                      {row.session_type === 'HEAT' ? t('pilot.heat') : t('pilot.practice')}
                                    </Badge>
                                  ) : (
                                    '—'
                                  )}
                                </TableCell>
                                {sections.voltage ? (
                                  <TableCell>
                                    {row.supply_voltage_volts != null ? (
                                      <span className="inline-flex items-center gap-1">
                                        <Zap className="size-3.5 text-muted-foreground" aria-hidden />
                                        {Number(row.supply_voltage_volts).toFixed(2)}
                                      </span>
                                    ) : (
                                      '—'
                                    )}
                                  </TableCell>
                                ) : null}
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    ) : (
                      <p className="text-sm text-muted-foreground">{t('pilot.noTimings')}</p>
                    )}
                  </CardContent>
                </Card>
              </section>
            ) : null}

            {(sections.organized && organized.length > 0) || (sections.participated && participated.length > 0) ? (
              <div className="grid gap-6 xl:grid-cols-2">
                {sections.organized && organized.length > 0 ? (
                  <section id="organized" className="scroll-mt-4">
                    <Card className="h-full">
                      <CardHeader>
                        <CardTitle className="flex items-center gap-2 text-lg">
                          <Trophy className="size-5" />
                          {t('pilot.organized')}
                        </CardTitle>
                      </CardHeader>
                      <CardContent>
                        <ul className="space-y-2">
                          {organized.map((c) => (
                            <li
                              key={c.id}
                              className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2 last:border-0"
                            >
                              <span className="font-medium">{c.name}</span>
                              {c.public_slug ? (
                                <Link
                                  to={`/competitions/status/${c.public_slug}`}
                                  className="text-sm text-primary underline-offset-4 hover:underline"
                                >
                                  {t('pilot.viewStatus')}
                                </Link>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      </CardContent>
                    </Card>
                  </section>
                ) : null}

                {sections.participated && participated.length > 0 ? (
                  <section id="participated" className="scroll-mt-4">
                    <Card className="h-full">
                      <CardHeader>
                        <CardTitle className="flex items-center gap-2 text-lg">
                          <Users className="size-5" />
                          {t('pilot.participated')}
                        </CardTitle>
                        <CardDescription>{t('pilot.participatedHint')}</CardDescription>
                      </CardHeader>
                      <CardContent>
                        <ul className="space-y-2">
                          {participated.map((p) => (
                            <li
                              key={p.competition_id}
                              className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2 last:border-0"
                            >
                              <div>
                                <span className="font-medium">{p.competition_name}</span>
                                {p.driver_name ? (
                                  <span className="ml-2 text-sm text-muted-foreground">({p.driver_name})</span>
                                ) : null}
                              </div>
                              {p.public_slug ? (
                                <Link
                                  to={`/competitions/status/${p.public_slug}`}
                                  className="text-sm text-primary underline-offset-4 hover:underline"
                                >
                                  {t('pilot.viewStatus')}
                                </Link>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      </CardContent>
                    </Card>
                  </section>
                ) : null}
              </div>
            ) : null}

            {sections.compare ? (
              <section id="compare" className="scroll-mt-4">
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-lg">
                      <GitCompare className="size-5" />
                      {t('pilot.compareTitle')}
                    </CardTitle>
                    <CardDescription>{t('pilot.compareHint')}</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="flex flex-wrap gap-2">
                      <Input
                        placeholder={t('pilot.compareSlugPlaceholder')}
                        value={compareSlug}
                        onChange={(e) => setCompareSlug(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') runCompare();
                        }}
                        className="max-w-xs"
                        aria-label={t('pilot.compareWith')}
                      />
                      <Button type="button" onClick={runCompare} disabled={compareLoading || !compareSlug.trim()}>
                        {compareLoading ? t('common:loading') : t('pilot.compareButton')}
                      </Button>
                    </div>
                    {compareError && (
                      <Alert variant="destructive">
                        <AlertDescription>{compareError}</AlertDescription>
                      </Alert>
                    )}
                    {compareData?.circuits?.length > 0 && (
                      <div className="space-y-3">
                        <p className="text-sm text-muted-foreground">
                          {t('pilot.compareWins', {
                            name: compareData.pilot_a?.display_name || slug,
                            count: compareData.wins_a,
                            total: compareData.circuits_compared,
                          })}
                        </p>
                        <div className="overflow-x-auto rounded-md border">
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead>{t('pilot.compareCircuit')}</TableHead>
                                <TableHead>{compareData.pilot_a?.display_name || t('pilot.compareYou')}</TableHead>
                                <TableHead>{compareData.pilot_b?.display_name || t('pilot.compareThem')}</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {compareData.circuits.map((row) => (
                                <TableRow key={row.circuit_key}>
                                  <TableCell className="font-medium">{row.circuit_name}</TableCell>
                                  <TableCell
                                    className={`font-mono ${row.leader === 'a' ? 'font-semibold text-green-600 dark:text-green-400' : ''}`}
                                  >
                                    {row.pilot_a?.best_lap_time}
                                  </TableCell>
                                  <TableCell
                                    className={`font-mono ${row.leader === 'b' ? 'font-semibold text-green-600 dark:text-green-400' : ''}`}
                                  >
                                    {row.pilot_b?.best_lap_time}
                                  </TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        </div>
                      </div>
                    )}
                    {compareData && !compareData.circuits?.length && !compareError && (
                      <p className="text-sm text-muted-foreground">{t('pilot.compareNoData')}</p>
                    )}
                  </CardContent>
                </Card>
              </section>
            ) : null}

            {!sections.collection && !sections.best_times && !sections.upcoming_competitions ? (
              <>
                <Separator />
                <EmptyState>{t('pilot.collectionHidden')}</EmptyState>
              </>
            ) : null}
          </div>
        </div>
      </div>
      <VehicleDialog vehicle={openVehicle} onOpenChange={(open) => !open && setOpenVehicle(null)} t={t} />
      <Footer />
    </div>
  );
};

export default PublicPilotProfile;
