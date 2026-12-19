import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import {
  Plus,
  Users,
  Calendar,
  Trophy,
  Flag,
  Link2,
  ChevronRight,
  MoreVertical,
  Search,
  Trash2,
  MapPin,
  Copy,
} from 'lucide-react';
import DuplicateCompetitionDialog from '../components/competition/DuplicateCompetitionDialog';
import { formatCompetitionEventDate } from '../utils/competitionEventInfo';
import axios from '../lib/axios';
import { Button } from '../components/ui/button';
import { Card, CardContent } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Alert, AlertDescription } from '../components/ui/alert';
import { Tabs, TabsList, TabsTrigger } from '../components/ui/tabs';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../components/ui/dropdown-menu';
import { Spinner } from '../components/ui/spinner';
import { toast } from 'sonner';
import { useAuth } from '../context/AuthContext';
import { isLicenseAdminUser } from '../lib/licenseAdmin';
import CompetitionStatusBadge from '../components/CompetitionStatusBadge';
import ConfirmDialog from '../components/competition/ConfirmDialog';
import CreateCompetitionWizard from '../components/competition/CreateCompetitionWizard';
import { competitionPublicSignupUrl } from '../utils/clubEventCalendarExport';
import { competitionDetailPath } from '../utils/competitionRoutes';

const COMPETITIONS_DEBUG_ORG_KEY = 'scalextric_competitions_for_organizer';
const STATUS_FILTERS = ['all', 'draft', 'published', 'running', 'closed'];

function isUuidString(s) {
  return (
    typeof s === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(s.trim())
  );
}

/** Texto y sección del botón principal de cada tarjeta. */
function cardTarget(competition) {
  if (competition.viewer_role === 'participant') return { key: 'viewPerformance', section: 'results' };
  if (competition.status === 'running') return { key: 'goToRace', section: 'race' };
  if (competition.status === 'closed') return { key: 'viewResults', section: 'results' };
  return { key: 'openCompetition', section: undefined };
}

const Competitions = () => {
  const { t, i18n } = useTranslation('competitions');
  const { user } = useAuth();
  const isLicenseAdmin = isLicenseAdminUser(user);
  const navigate = useNavigate();
  const [competitions, setCompetitions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [deleteId, setDeleteId] = useState(null);
  const [duplicateSource, setDuplicateSource] = useState(null);
  const [roleTab, setRoleTab] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [query, setQuery] = useState('');

  const [debugOrganizerId, setDebugOrganizerId] = useState(null);
  const [debugOrganizerInput, setDebugOrganizerInput] = useState('');
  const [debugLookupLoading, setDebugLookupLoading] = useState(false);

  useEffect(() => {
    if (!isLicenseAdmin) return;
    try {
      const stored = sessionStorage.getItem(COMPETITIONS_DEBUG_ORG_KEY);
      if (stored && isUuidString(stored)) setDebugOrganizerId(stored.trim());
    } catch (_) {
      /* ignore */
    }
  }, [isLicenseAdmin]);

  const loadCompetitions = useCallback(async () => {
    try {
      setLoading(true);
      const params = {};
      if (debugOrganizerId) params.for_organizer = debugOrganizerId;
      const response = await axios.get('/competitions/my-competitions', { params });
      setCompetitions(Array.isArray(response.data) ? response.data : []);
      setError(null);
    } catch (err) {
      console.error('Error al cargar competiciones:', err);
      setError(err.response?.data?.error || t('list.loadError'));
    } finally {
      setLoading(false);
    }
  }, [debugOrganizerId, t]);

  useEffect(() => {
    loadCompetitions();
  }, [loadCompetitions]);

  const counts = useMemo(
    () => ({
      all: competitions.length,
      organizer: competitions.filter((c) => c.viewer_role !== 'participant').length,
      participant: competitions.filter((c) => c.viewer_role === 'participant').length,
    }),
    [competitions],
  );

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return competitions.filter((c) => {
      if (roleTab === 'organizer' && c.viewer_role === 'participant') return false;
      if (roleTab === 'participant' && c.viewer_role !== 'participant') return false;
      if (statusFilter !== 'all' && (c.status || 'published') !== statusFilter) return false;
      if (!q) return true;
      const haystack = [c.name, c.circuit_name, c.circuits?.name].filter(Boolean).join(' ').toLowerCase();
      return haystack.includes(q);
    });
  }, [competitions, roleTab, statusFilter, query]);

  const copyPublicSignupLink = async (slug) => {
    const url = competitionPublicSignupUrl(slug);
    if (!url || !navigator.clipboard?.writeText) {
      toast.error(t('detail.signupLinkCopyError'));
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      toast.success(t('detail.signupLinkCopied'));
    } catch {
      toast.error(t('detail.signupLinkCopyError'));
    }
  };

  const confirmDelete = async () => {
    if (!deleteId) return;
    try {
      await axios.delete(`/competitions/${deleteId}`);
      setDeleteId(null);
      toast.success(t('list.deleted'));
      loadCompetitions();
    } catch (err) {
      console.error('Error al eliminar competición:', err);
      const msg =
        err.response?.status === 404
          ? t('list.deleteForbidden')
          : err.response?.data?.error || t('list.deleteError');
      toast.error(msg);
    }
  };

  const formatDate = (dateString) =>
    new Date(dateString).toLocaleDateString(i18n.language, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });

  const applyDebugOrganizerView = async () => {
    const raw = debugOrganizerInput.trim();
    if (!raw) {
      toast.error(t('list.debug.empty'));
      return;
    }
    try {
      setDebugLookupLoading(true);
      let uid = null;
      if (raw.includes('@')) {
        const { data } = await axios.get('/license-account/admin/lookup', { params: { email: raw } });
        uid = data?.user_id;
        if (!uid) {
          toast.error(t('list.debug.notFound'));
          return;
        }
      } else if (isUuidString(raw)) {
        uid = raw.trim();
      } else {
        toast.error(t('list.debug.invalid'));
        return;
      }
      setDebugOrganizerId(uid);
      try {
        sessionStorage.setItem(COMPETITIONS_DEBUG_ORG_KEY, uid);
      } catch (_) {
        /* ignore */
      }
      setDebugOrganizerInput('');
      toast.success(t('list.debug.applied'));
    } catch (e) {
      console.error(e);
      toast.error(e.response?.data?.error || t('list.debug.lookupError'));
    } finally {
      setDebugLookupLoading(false);
    }
  };

  const clearDebugOrganizerView = () => {
    setDebugOrganizerId(null);
    try {
      sessionStorage.removeItem(COMPETITIONS_DEBUG_ORG_KEY);
    } catch (_) {
      /* ignore */
    }
    toast.message(t('list.debug.cleared'));
  };

  if (loading) {
    return (
      <div className="flex justify-center items-center min-h-[50vh]">
        <Spinner className="size-8" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold">{t('title')}</h1>
          <p className="text-sm text-muted-foreground">
            {isLicenseAdmin && debugOrganizerId
              ? t('list.debugSubtitle', { id: debugOrganizerId })
              : t('list.subtitle')}
          </p>
        </div>
        <Button className="shrink-0 gap-2" onClick={() => setWizardOpen(true)}>
          <Plus className="size-4" />
          <span className="sm:hidden">{t('list.newShort')}</span>
          <span className="hidden sm:inline">{t('list.new')}</span>
        </Button>
      </div>

      <CreateCompetitionWizard open={wizardOpen} onOpenChange={setWizardOpen} />
      <DuplicateCompetitionDialog
        competition={duplicateSource}
        open={Boolean(duplicateSource)}
        onOpenChange={(open) => !open && setDuplicateSource(null)}
      />
      <ConfirmDialog
        open={Boolean(deleteId)}
        onOpenChange={(open) => !open && setDeleteId(null)}
        title={t('list.deleteConfirm.title')}
        description={t('list.deleteConfirm.description')}
        confirmLabel={t('list.delete')}
        destructive
        onConfirm={confirmDelete}
      />

      {isLicenseAdmin && (
        <Card className="border-dashed">
          <CardContent className="pt-4 space-y-3">
            <p className="text-sm font-medium">{t('list.debug.title')}</p>
            <p className="text-xs text-muted-foreground">
              {t('list.debug.text')}{' '}
              <code className="text-xs bg-muted px-1 rounded">LICENSE_ADMIN_EMAILS</code>
            </p>
            <div className="flex flex-col sm:flex-row gap-2 sm:items-end">
              <div className="flex-1 space-y-1">
                <Label htmlFor="debug-organizer">{t('list.debug.label')}</Label>
                <Input
                  id="debug-organizer"
                  placeholder={t('list.debug.placeholder')}
                  value={debugOrganizerInput}
                  onChange={(e) => setDebugOrganizerInput(e.target.value)}
                  disabled={debugLookupLoading}
                />
              </div>
              <Button type="button" variant="secondary" disabled={debugLookupLoading} onClick={applyDebugOrganizerView}>
                {debugLookupLoading ? t('list.debug.searching') : t('list.debug.apply')}
              </Button>
              <Button type="button" variant="outline" disabled={!debugOrganizerId} onClick={clearDebugOrganizerView}>
                {t('list.debug.reset')}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {competitions.length === 0 ? (
        <Card className="text-center py-12">
          <CardContent>
            <Trophy className="size-12 mx-auto text-muted-foreground mb-4" />
            <h2 className="mb-2 font-semibold">{t('list.emptyTitle')}</h2>
            <p className="text-muted-foreground mb-6">{t('list.emptyText')}</p>
            <Button onClick={() => setWizardOpen(true)} className="flex items-center gap-2 mx-auto">
              <Plus className="size-4" />
              {t('list.createFirst')}
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          {counts.participant > 0 && counts.organizer > 0 && (
            <Tabs value={roleTab} onValueChange={setRoleTab}>
              <TabsList className="grid w-full max-w-md grid-cols-3">
                {['all', 'organizer', 'participant'].map((key) => (
                  <TabsTrigger key={key} value={key}>
                    {t(`list.roles.${key}`, { count: counts[key] })}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          )}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative sm:max-w-sm sm:flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="pl-9"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('list.searchPlaceholder')}
                aria-label={t('list.searchPlaceholder')}
              />
            </div>
            <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label={t('list.statusFilter')}>
              {STATUS_FILTERS.map((key) => (
                <Button
                  key={key}
                  type="button"
                  size="sm"
                  variant={statusFilter === key ? 'default' : 'outline'}
                  className="h-8 shrink-0 rounded-full"
                  onClick={() => setStatusFilter(key)}
                  aria-pressed={statusFilter === key}
                >
                  {t(`list.filters.${key}`)}
                </Button>
              ))}
            </div>
          </div>

          {visible.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">{t('list.noMatches')}</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {visible.map((competition) => {
                const participantCount = competition.participants_count ?? 0;
                const slotCap = competition.num_slots ?? 0;
                const occupancyPct = slotCap > 0 ? Math.min(100, (participantCount / slotCap) * 100) : 0;
                const enrolledOnly = competition.viewer_role === 'participant';
                const canManage = isLicenseAdmin || user?.id === competition.organizer;
                const target = cardTarget(competition);
                const circuit = competition.circuit_name || competition.circuits?.name;
                const hasMenu = (competition.public_slug && !enrolledOnly) || canManage;
                return (
                  <Card key={competition.id} className="overflow-hidden transition-shadow hover:shadow-md">
                    <CardContent className="space-y-3 p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h2 className="truncate font-semibold">{competition.name}</h2>
                          <div className="mt-1 flex flex-wrap items-center gap-2">
                            <CompetitionStatusBadge status={competition.status} />
                            {enrolledOnly && <Badge variant="secondary">{t('list.enrolledBadge')}</Badge>}
                          </div>
                        </div>
                        {hasMenu && (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon" className="size-8 shrink-0" aria-label={t('detail.menu.label')}>
                                <MoreVertical className="size-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              {competition.public_slug && !enrolledOnly && (
                                <DropdownMenuItem onSelect={() => copyPublicSignupLink(competition.public_slug)}>
                                  <Link2 className="size-4" />
                                  {t('list.copyPublicLink')}
                                </DropdownMenuItem>
                              )}
                              {canManage && (
                                <>
                                  <DropdownMenuItem onSelect={() => setDuplicateSource(competition)}>
                                    <Copy className="size-4" />
                                    {t('duplicate.menu')}
                                  </DropdownMenuItem>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem
                                    className="text-destructive focus:text-destructive"
                                    onSelect={() => setDeleteId(competition.id)}
                                  >
                                    <Trash2 className="size-4" />
                                    {t('list.delete')}
                                  </DropdownMenuItem>
                                </>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )}
                      </div>

                      <div className="space-y-1.5 text-sm text-muted-foreground">
                        <div className="flex items-center gap-2">
                          <Users className="size-4 shrink-0" />
                          <span>
                            {t('list.pilots', { count: participantCount, slots: slotCap })}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <Trophy className="size-4 shrink-0" />
                          <span>
                            {t('list.roundsCount', { count: competition.rounds })}
                            {competition.laps_per_round
                              ? ` · ${t('list.lapsPerRound', { count: competition.laps_per_round })}`
                              : ''}
                          </span>
                        </div>
                        {circuit && (
                          <div className="flex items-center gap-2">
                            <Flag className="size-4 shrink-0" />
                            <span className="truncate">{circuit}</span>
                          </div>
                        )}
                        <div className="flex items-center gap-2">
                          <Calendar className="size-4 shrink-0" />
                          <span>
                            {formatCompetitionEventDate(competition, i18n.language) ||
                              t('list.created', { date: formatDate(competition.created_at) })}
                          </span>
                        </div>
                        {competition.location && (
                          <div className="flex items-center gap-2">
                            <MapPin className="size-4 shrink-0" />
                            <span className="truncate">{competition.location}</span>
                          </div>
                        )}
                      </div>

                      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                        <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${occupancyPct}%` }} />
                      </div>

                      <Button
                        variant={competition.status === 'running' ? 'default' : 'outline'}
                        className="w-full justify-between"
                        onClick={() =>
                          navigate(competitionDetailPath(competition.id, target.section ? { section: target.section } : {}))
                        }
                      >
                        {t(`list.${target.key}`)}
                        <ChevronRight className="size-4" />
                      </Button>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default Competitions;
