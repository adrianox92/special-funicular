import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Building2, CalendarDays, FileText, Link as LinkIcon, MapPin, Globe, Megaphone, Users, Flag, Trophy } from 'lucide-react';
import axios from '../lib/axios';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import { Spinner } from '../components/ui/spinner';
import Footer from '../components/Footer';
import { cn } from '../lib/utils';
import { clubEventCategoryMeta } from '../constants/clubEventCategories';
import ClubCircuitLeaderboard from '../components/ClubCircuitLeaderboard';
import LeagueSeasonCalendar from '../components/league/LeagueSeasonCalendar';
import LeagueStatusBadge from '../components/league/LeagueStatusBadge';
import { toIntlLocale } from '../i18n/localeUtils';

function formatClubDate(iso, locale) {
  if (!iso) return null;
  try {
    const intl = toIntlLocale(locale);
    return new Date(iso).toLocaleDateString(intl, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return null;
  }
}

function bodySnippet(text, max = 180) {
  if (!text || typeof text !== 'string') return null;
  const t = text.trim();
  if (!t) return null;
  if (t.length <= max) return t;
  return `${t.slice(0, max).trim()}…`;
}

const pageShellClass = 'w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8';

export default function PublicClubProfile() {
  const { slug } = useParams();
  const { t } = useTranslation('leagues');
  const { t: tc, i18n } = useTranslation('clubs');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [data, setData] = useState(null);
  const [joinOpen, setJoinOpen] = useState(false);
  const [publicCircuitId, setPublicCircuitId] = useState(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        const res = await axios.get(`/public/clubs/by-slug/${encodeURIComponent(slug)}/profile`);
        if (!cancelled) {
          setData(res.data);
          setError(null);
          const circuits = res.data?.circuits || [];
          if (circuits.length > 0) {
            setPublicCircuitId(circuits[0].id);
          }
        }
      } catch (e) {
        if (!cancelled) {
          setError(e.response?.data?.error || tc('publicProfile.notFound'));
          setData(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [slug, tc]);

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col">
        <div className={`flex flex-1 flex-col items-center justify-center py-24 ${pageShellClass}`}>
          <Spinner className="size-8 mb-4" />
          <p className="text-muted-foreground">{tc('publicProfile.loading')}</p>
        </div>
        <Footer />
      </div>
    );
  }

  if (error || !data?.club) {
    return (
      <div className="flex min-h-screen flex-col">
        <div className={`${pageShellClass} flex flex-1 flex-col items-center justify-center py-16 text-center`}>
          <p className="text-muted-foreground mb-6">{error || tc('publicProfile.notFound')}</p>
          <Button asChild variant="outline">
            <Link to="/">{tc('publicProfile.backHome')}</Link>
          </Button>
        </div>
        <Footer />
      </div>
    );
  }

  const {
    club,
    upcoming_events: upcomingEvents,
    board_items: boardItems = [],
    circuits = [],
    leagues = [],
  } = data;

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <div className={`flex-1 space-y-8 py-10 ${pageShellClass}`}>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-2xl">
              <Building2 className="size-7" />
              {club.name}
            </CardTitle>
            {club.city ? (
              <p className="text-muted-foreground flex items-center gap-2 text-sm">
                <MapPin className="size-4 shrink-0" />
                {club.city}
              </p>
            ) : null}
            {club.website_url ? (
              <a
                href={club.website_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 text-sm text-primary hover:underline"
              >
                <Globe className="size-4" />
                {tc('publicProfile.website')}
              </a>
            ) : null}
          </CardHeader>
          <CardContent className="space-y-4">
            {club.description ? (
              <p className="text-muted-foreground whitespace-pre-wrap">{club.description}</p>
            ) : (
              <p className="text-muted-foreground italic">{tc('publicProfile.noDescription')}</p>
            )}
            <Button className="gap-2" onClick={() => setJoinOpen(true)}>
              <Users className="size-4" />
              {tc('publicProfile.join')}
            </Button>
          </CardContent>
        </Card>

        {club.leaderboard_public && circuits.length > 0 ? (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Flag className="size-5" />
                {tc('publicProfile.circuitsTitle')}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {circuits.map((c) => (
                  <Button
                    key={c.id}
                    type="button"
                    size="sm"
                    variant={publicCircuitId === c.id ? 'default' : 'outline'}
                    onClick={() => setPublicCircuitId(c.id)}
                  >
                    {c.name}
                  </Button>
                ))}
              </div>
              {publicCircuitId ? (
                <ClubCircuitLeaderboard
                  publicSlug={club.slug}
                  circuitId={publicCircuitId}
                  circuits={circuits}
                />
              ) : null}
            </CardContent>
          </Card>
        ) : null}

        {boardItems.length > 0 ? (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Megaphone className="size-5" />
                {tc('publicProfile.boardTitle')}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="space-y-4">
                {boardItems.map((item) => {
                  const snippet = bodySnippet(item.body);
                  const published = formatClubDate(item.created_at, i18n.language);
                  return (
                    <li key={item.id} className="border-b border-border pb-4 last:border-0 last:pb-0">
                      <p className="font-medium">{item.title}</p>
                      {snippet ? <p className="text-sm mt-1 text-muted-foreground whitespace-pre-wrap">{snippet}</p> : null}
                      <div className="mt-2 flex flex-col gap-2 text-sm">
                        {item.link_url ? (
                          <a
                            href={item.link_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-2 text-primary underline-offset-4 hover:underline"
                          >
                            <LinkIcon className="size-4 shrink-0" />
                            {item.link_label || item.link_url}
                          </a>
                        ) : null}
                        {item.document_url ? (
                          <a
                            href={item.document_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-2 text-primary underline-offset-4 hover:underline"
                          >
                            <FileText className="size-4 shrink-0" />
                            {item.document_label || tc('publicProfile.document')}
                          </a>
                        ) : null}
                      </div>
                      {published ? (
                        <p className="text-xs text-muted-foreground mt-2">{tc('publicProfile.publishedOn', { date: published })}</p>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </CardContent>
          </Card>
        ) : null}

        {leagues.length > 0 ? (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Trophy className="size-5" />
                {t('calendar.clubSectionTitle')}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-8">
              {leagues.map((lg) => (
                <div key={lg.id || lg.slug} className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-medium">{lg.name}</h3>
                      <LeagueStatusBadge status={lg.status} />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button variant="outline" size="sm" asChild>
                        <Link to={`/leagues/signup/${encodeURIComponent(lg.slug)}`}>
                          {t('calendar.openLeague')}
                        </Link>
                      </Button>
                      <Button variant="outline" size="sm" asChild>
                        <Link to={`/leagues/standings/${encodeURIComponent(lg.slug)}`}>
                          {t('standings.title')}
                        </Link>
                      </Button>
                    </div>
                  </div>
                  <LeagueSeasonCalendar
                    competitions={lg.competitions || []}
                    variant="public"
                    compact
                    showTitle={false}
                  />
                </div>
              ))}
            </CardContent>
          </Card>
        ) : null}

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <CalendarDays className="size-5" />
              {tc('publicProfile.upcomingEvents')}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {!upcomingEvents?.length ? (
              <p className="text-muted-foreground text-sm">{tc('publicProfile.noUpcoming')}</p>
            ) : (
              <ul className="space-y-4">
                {upcomingEvents.map((ev) => {
                  const cat = clubEventCategoryMeta(ev.event_category);
                  return (
                    <li key={ev.id} className="border-b border-border pb-4 last:border-0 last:pb-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-medium">{ev.title}</p>
                        <Badge variant="outline" className={cn('shrink-0 text-xs font-normal', cat.badgeClass)}>
                          {cat.label}
                        </Badge>
                      </div>
                      <p className="text-sm text-muted-foreground">
                        {ev.event_date}
                        {ev.start_time ? ` · ${ev.start_time}` : ''}
                        {ev.location ? ` · ${ev.location}` : ''}
                      </p>
                      {ev.description ? <p className="text-sm mt-1 text-muted-foreground">{ev.description}</p> : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        <Dialog open={joinOpen} onOpenChange={setJoinOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{tc('publicProfile.joinTitle', { name: club.name })}</DialogTitle>
              <DialogDescription>
                {tc('publicProfile.joinBody')}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setJoinOpen(false)}>
                {tc('publicProfile.close')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
      <Footer />
    </div>
  );
}
