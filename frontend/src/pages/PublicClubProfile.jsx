import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Flag, Trophy } from 'lucide-react';
import axios from '../lib/axios';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Skeleton } from '../components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '../components/ui/tabs';
import Footer from '../components/Footer';
import ClubCircuitLeaderboard from '../components/ClubCircuitLeaderboard';
import LeagueSeasonCalendar from '../components/league/LeagueSeasonCalendar';
import LeagueStatusBadge from '../components/league/LeagueStatusBadge';
import ClubHero from '../components/club-profile/ClubHero';
import ClubEventsCard from '../components/club-profile/ClubEventsCard';
import ClubRecentResultsCard from '../components/club-profile/ClubRecentResultsCard';
import ClubAboutCard from '../components/club-profile/ClubAboutCard';
import ClubBoardCard from '../components/club-profile/ClubBoardCard';
import { BRAND } from '../utils/documentTitle';

const pageShellClass = 'w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8';

function ProfileSkeleton() {
  return (
    <>
      <div className="bg-zinc-900">
        <div className={`${pageShellClass} flex items-center gap-6 py-14`}>
          <Skeleton className="size-24 rounded-2xl bg-white/10 sm:size-28" />
          <div className="flex-1 space-y-3">
            <Skeleton className="h-10 w-2/3 bg-white/10" />
            <Skeleton className="h-4 w-40 bg-white/10" />
          </div>
        </div>
      </div>
      <div className={`${pageShellClass} grid gap-6 py-8 lg:grid-cols-3`}>
        <div className="space-y-6 lg:col-span-2">
          <Skeleton className="h-64 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
        <Skeleton className="h-72 w-full" />
      </div>
    </>
  );
}

export default function PublicClubProfile() {
  const { slug } = useParams();
  const { t } = useTranslation('leagues');
  const { t: tc } = useTranslation('clubs');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [data, setData] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [publicCircuitId, setPublicCircuitId] = useState(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (reloadKey === 0) setLoading(true);
        const res = await axios.get(`/public/clubs/by-slug/${encodeURIComponent(slug)}/profile`);
        if (!cancelled) {
          setData(res.data);
          setError(null);
          const circuits = res.data?.circuits || [];
          if (circuits.length > 0) {
            setPublicCircuitId((prev) => prev || circuits[0].id);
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
  }, [slug, tc, reloadKey]);

  const clubName = data?.club?.name;
  useEffect(() => {
    if (!clubName) return undefined;
    const previous = document.title;
    document.title = `${clubName} | ${BRAND}`;
    return () => {
      document.title = previous;
    };
  }, [clubName]);

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col">
        <div className="flex-1" aria-busy="true" aria-label={tc('publicProfile.loading')}>
          <ProfileSkeleton />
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
    stats,
    viewer,
    upcoming_events: upcomingEvents = [],
    recent_results: recentResults = [],
    board_items: boardItems = [],
    circuits = [],
    leagues = [],
  } = data;
  const showCircuits = club.leaderboard_public && circuits.length > 0;

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <ClubHero club={club} stats={stats} viewer={viewer} onChanged={() => setReloadKey((k) => k + 1)} />

      <div className={`flex-1 py-8 ${pageShellClass}`}>
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="min-w-0 space-y-6 lg:col-span-2">
            <ClubEventsCard events={upcomingEvents} />
            <ClubRecentResultsCard results={recentResults} />

            {showCircuits ? (
              <section className="space-y-3">
                <h2 className="flex items-center gap-2 text-lg font-semibold">
                  <Flag className="size-5 text-red-600" />
                  {tc('publicProfile.circuitsTitle')}
                </h2>
                {circuits.length > 1 ? (
                  <Tabs value={publicCircuitId || undefined} onValueChange={setPublicCircuitId}>
                    <TabsList className="h-auto max-w-full flex-wrap justify-start">
                      {circuits.map((c) => (
                        <TabsTrigger key={c.id} value={c.id}>
                          {c.name}
                        </TabsTrigger>
                      ))}
                    </TabsList>
                  </Tabs>
                ) : null}
                {publicCircuitId ? (
                  <ClubCircuitLeaderboard publicSlug={club.slug} circuitId={publicCircuitId} circuits={circuits} />
                ) : null}
              </section>
            ) : null}
          </div>

          <aside className="min-w-0 space-y-6">
            <ClubAboutCard description={club.description} />
            <ClubBoardCard items={boardItems} />
            {leagues.length > 0 ? (
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-lg">
                    <Trophy className="size-5 text-red-600" />
                    {t('calendar.clubSectionTitle')}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-6">
                  {leagues.map((lg) => (
                    <div key={lg.id || lg.slug} className="space-y-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-medium">{lg.name}</h3>
                        <LeagueStatusBadge status={lg.status} />
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button variant="outline" size="sm" asChild>
                          <Link to={`/leagues/signup/${encodeURIComponent(lg.slug)}`}>{t('calendar.openLeague')}</Link>
                        </Button>
                        <Button variant="outline" size="sm" asChild>
                          <Link to={`/leagues/standings/${encodeURIComponent(lg.slug)}`}>{t('standings.title')}</Link>
                        </Button>
                      </div>
                      <LeagueSeasonCalendar competitions={lg.competitions || []} variant="public" compact showTitle={false} />
                    </div>
                  ))}
                </CardContent>
              </Card>
            ) : null}
          </aside>
        </div>
      </div>

      <Footer />
    </div>
  );
}
