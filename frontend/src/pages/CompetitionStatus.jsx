import React, { useState, useEffect, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  Trophy,
  Users,
  Flag,
  Clock,
  Check,
  Tv,
  Star,
  Route,
  AlertTriangle,
  FileSpreadsheet,
  FileText,
  Table2,
  ChevronDown,
  ChevronRight,
  Share2,
  MapPin,
  CalendarClock,
} from 'lucide-react';
import { formatCompetitionEventDate } from '../utils/competitionEventInfo';
import axios from '../lib/axios';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Alert, AlertDescription } from '../components/ui/alert';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs';
import { ResponsiveTabsNav } from '../components/ui/responsive-tabs-nav';
import { Spinner } from '../components/ui/spinner';
import { formatTimeDiff } from '../utils/formatTimeDiff';
import {
  buildRoundLeaderboard,
  ROUND_TIME_PLACEHOLDER,
  timingAdjustedSeconds,
  usableBestLapSeconds,
} from '../utils/competitionRoundStandings';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';

async function toastBlobError(err, fallback) {
  try {
    const data = err.response?.data;
    if (data instanceof Blob) {
      const t = await data.text();
      const j = JSON.parse(t);
      if (j?.error && typeof j.error === 'string') {
        toast.error(j.error);
        return;
      }
    }
  } catch (_) {}
  toast.error(err.response?.data?.error || fallback);
}

const CompetitionStatus = () => {
  const { t, i18n } = useTranslation('competitions');
  const { slug } = useParams();
  const navigate = useNavigate();
  const [competitionData, setCompetitionData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [roundDetail, setRoundDetail] = useState(null);
  const [rules, setRules] = useState([]);
  const [selectedRound, setSelectedRound] = useState(1);
  const [showGeneralExtraColumns, setShowGeneralExtraColumns] = useState(false);
  const [participantDetailsOpen, setParticipantDetailsOpen] = useState(false);
  const [activeClassificationTab, setActiveClassificationTab] = useState('general');
  const [activeTab, setActiveTab] = useState('summary');

  const statusTabOptions = useMemo(
    () => [
      { value: 'summary', label: t('publicStatusPage.tabs.summary') },
      { value: 'general', label: t('publicStatusPage.tabs.general') },
      { value: 'round', label: t('publicStatusPage.tabs.round') },
    ],
    [t],
  );

  useEffect(() => {
    loadCompetitionStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  useEffect(() => {
    setSelectedRound(1);
  }, [slug]);

  useEffect(() => {
    const max = competitionData?.competition?.rounds;
    if (typeof max === 'number' && max >= 1 && selectedRound > max) {
      setSelectedRound(max);
    }
  }, [competitionData?.competition?.rounds, selectedRound]);

  const roundBoard = useMemo(() => {
    if (!competitionData?.participants) {
      return { isComplete: true, leaderAdjustedSeconds: null, rows: [] };
    }
    return buildRoundLeaderboard(competitionData.participants, selectedRound);
  }, [competitionData, selectedRound]);

  const categoryNameById = useMemo(() => {
    const map = {};
    (competitionData?.categories || []).forEach((cat) => {
      map[cat.id] = cat.name;
    });
    (competitionData?.category_rankings || []).forEach((ranking) => {
      if (ranking.category_id && ranking.category_name) {
        map[ranking.category_id] = ranking.category_name;
      }
    });
    return map;
  }, [competitionData?.categories, competitionData?.category_rankings]);

  const loadCompetitionStatus = async () => {
    try {
      setLoading(true);
      setError(null);
      const response = await axios.get(`/public-signup/${slug}/status`);
      setCompetitionData(response.data);
      const rulesResponse = await axios.get(`/public-signup/${slug}/rules`);
      setRules(rulesResponse.data);
    } catch (err) {
      console.error('Error al cargar el estado:', err);
      setError(err.response?.data?.error || t('publicStatusPage.loadError'));
    } finally {
      setLoading(false);
    }
  };

  const formatTime = (time) => time || '-';
  const formatDate = (dateString) =>
    new Date(dateString).toLocaleDateString(i18n.language, { year: 'numeric', month: 'long', day: 'numeric' });

  const timeStringToSeconds = (str) => {
    if (!str) return 0;
    const match = str.match(/^(\d{2}):(\d{2})\.(\d{3})$/);
    if (!match) return 0;
    const [, min, sec, ms] = match.map(Number);
    return min * 60 + sec + ms / 1000;
  };

  const secondsToTimeString = (seconds) => {
    if (typeof seconds !== 'number' || isNaN(seconds)) return '00:00.000';
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = (seconds % 60).toFixed(3);
    return `${String(minutes).padStart(2, '0')}:${remainingSeconds.padStart(6, '0')}`;
  };

  const getPositionVariant = (position) => {
    if (position === 1) return 'default';
    if (position === 2) return 'secondary';
    if (position === 3) return 'outline';
    return 'secondary';
  };

  const handlePresentationMode = () => navigate(`/competitions/presentation/${slug}`);

  const triggerBlobDownload = (data, filename) => {
    const blob = data instanceof Blob ? data : new Blob([data]);
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  };

  const handleExportCsv = async () => {
    try {
      const response = await axios.get(`/public-signup/${slug}/export/csv`, { responseType: 'blob' });
      const name =
        competitionData?.competition?.name?.replace(/[^a-zA-Z0-9]/g, '_') ||
        slug ||
        'competicion';
      triggerBlobDownload(response.data, `competicion_${name}_${new Date().toISOString().split('T')[0]}.csv`);
    } catch (err) {
      console.error(err);
      await toastBlobError(err, t('export.error', { format: 'CSV' }));
    }
  };

  const handleExportPdf = async () => {
    try {
      const response = await axios.get(`/public-signup/${slug}/export/pdf`, { responseType: 'blob' });
      const name =
        competitionData?.competition?.name?.replace(/[^a-zA-Z0-9]/g, '_') ||
        slug ||
        'competicion';
      triggerBlobDownload(response.data, `competicion_${name}_${new Date().toISOString().split('T')[0]}.pdf`);
    } catch (err) {
      console.error(err);
      await toastBlobError(err, t('export.error', { format: 'PDF' }));
    }
  };

  const handleExportXlsx = async () => {
    try {
      const response = await axios.get(`/public-signup/${slug}/export/xlsx`, { responseType: 'blob' });
      const name =
        competitionData?.competition?.name?.replace(/[^a-zA-Z0-9]/g, '_') ||
        slug ||
        'competicion';
      triggerBlobDownload(response.data, `competicion_${name}_${new Date().toISOString().split('T')[0]}.xlsx`);
    } catch (err) {
      console.error(err);
      await toastBlobError(err, t('export.error', { format: 'Excel' }));
    }
  };

  const handleExportSocial = async () => {
    try {
      const response = await axios.get(`/public-signup/${slug}/export/social`, { responseType: 'blob' });
      const name =
        competitionData?.competition?.name?.replace(/[^a-zA-Z0-9]/g, '_') ||
        slug ||
        'competicion';
      triggerBlobDownload(
        response.data,
        `competicion_${name}_social_${new Date().toISOString().split('T')[0]}.pdf`
      );
      toast.success(t('export.socialDone'));
    } catch (err) {
      console.error(err);
      await toastBlobError(err, t('export.error', { format: t('export.formats.social') }));
    }
  };

  const roundTotalAdjustedSeconds = (timing) => {
    const base = timeStringToSeconds(timing.total_time);
    const penalty = Number(timing.penalty_seconds) || 0;
    return base + penalty;
  };

  const roundChipLabel = (timing) => {
    if (timing.did_not_participate) return 'NP';
    const penalty = Number(timing.penalty_seconds) || 0;
    if (penalty > 0) {
      return secondsToTimeString(roundTotalAdjustedSeconds(timing));
    }
    return timing.total_time || '-';
  };

  const roundPenaltyTitle = (timing) => {
    const penalty = Number(timing.penalty_seconds) || 0;
    if (penalty <= 0) return undefined;
    return `Original: ${timing.total_time} + ${penalty.toFixed(3)}s penalización`;
  };

  const renderGeneralTotalCell = (participant) => {
    const totalTimeSeconds = timeStringToSeconds(participant.total_time);
    const penalty = Number(participant.penalty_seconds) || 0;
    if (penalty > 0) {
      return (
        <span title={`Original: ${secondsToTimeString(totalTimeSeconds)}`} className="cursor-help tabular-nums">
          {participant.total_time}{' '}
          <AlertTriangle className="inline size-3.5 align-middle text-amber-600" aria-hidden />
        </span>
      );
    }
    return <span className="tabular-nums">{participant.total_time || '—'}</span>;
  };

  const formatBestLapFromSeconds = (sec) => {
    if (sec == null || !Number.isFinite(sec) || sec <= 0) return '—';
    const minutes = Math.floor(sec / 60);
    const seconds = Math.floor(sec % 60);
    const ms = Math.round((sec - Math.floor(sec)) * 1000);
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
  };

  /** Mejor vuelta de una fila de ronda (solo carrera efectiva). */
  const roundRowBestLapDisplay = (timing) => {
    if (!timing) return ROUND_TIME_PLACEHOLDER;
    const s = usableBestLapSeconds(timing.best_lap_time);
    if (s == null) return ROUND_TIME_PLACEHOLDER;
    return formatBestLapFromSeconds(s);
  };

  if (loading) {
    return (
      <div className="flex flex-col justify-center items-center min-h-[50vh] py-12">
        <Spinner className="size-8 mb-4" />
        <p className="text-muted-foreground">{t('timingsPage.loading')}</p>
      </div>
    );
  }

  if (error) {
    return (
      <Alert variant="destructive">
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    );
  }

  if (!competitionData) {
    return (
      <Alert variant="destructive">
        <AlertDescription>{t('publicStatusPage.notFound')}</AlertDescription>
      </Alert>
    );
  }

  const {
    competition,
    status,
    participants,
    global_best_lap,
    category_rankings: categoryRankings = [],
    has_category_rules: hasCategoryRules = false,
  } = competitionData;
  const isCompleted = status.is_completed;

  const showCategoryColumn =
    activeClassificationTab === 'general' && Object.keys(categoryNameById).length > 0;

  const displayedGeneralParticipants = (() => {
    if (!competitionData) return [];
    const {
      participants: allParticipants,
      category_rankings: categoryRankings = [],
      has_category_rules: hasCategoryRules = false,
    } = competitionData;
    if (activeClassificationTab === 'general' || !hasCategoryRules) {
      return allParticipants;
    }
    const ranking = categoryRankings.find((r) => r.category_id === activeClassificationTab);
    return ranking?.sortedParticipants || [];
  })();

  const generalClassificationTitle =
    activeClassificationTab === 'general' || !hasCategoryRules
      ? t('publicStatusPage.tabs.general')
      : t('timingsPage.classification.categoryTitle', { name: categoryRankings.find((r) => r.category_id === activeClassificationTab)?.category_name || '' });

  const hasPowerStageRules = rules.some((r) => r.rule_type === 'power_stage');

  const renderGeneralClassificationTable = (rows) => (
    <div className="overflow-x-auto rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Pos.</TableHead>
            <TableHead>{t('timingsPage.cols.driver')}</TableHead>
            {showCategoryColumn && <TableHead>{t('publicStatusPage.cols.category')}</TableHead>}
            <TableHead>{t('timingsPage.cols.vehicle')}</TableHead>
            <TableHead className="tabular-nums">{t('timingsPage.cols.rounds')}</TableHead>
            <TableHead className="tabular-nums">{t('timingsPage.cols.totalTime')}</TableHead>
            {rules.length > 0 && hasPowerStageRules && (
              <TableHead className="tabular-nums">⚡ PS</TableHead>
            )}
            {rules.length > 0 && <TableHead className="tabular-nums">{t('timingsPage.cols.points')}</TableHead>}
            {showGeneralExtraColumns && (
              <>
                <TableHead className="tabular-nums">{t('timingsPage.cols.bestLap')}</TableHead>
                <TableHead className="tabular-nums">{t('publicStatusPage.cols.gapLeader')}</TableHead>
                <TableHead className="tabular-nums">{t('publicStatusPage.cols.gapPrev')}</TableHead>
              </>
            )}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((participant, idx) => {
            const totalTimeSeconds = timeStringToSeconds(participant.total_time);
            let leaderDiff = '-';
            let previousDiff = '-';
            if (idx > 0 && rows[0].total_time) {
              leaderDiff = formatTimeDiff(totalTimeSeconds - timeStringToSeconds(rows[0].total_time));
            }
            if (idx > 0 && rows[idx - 1].total_time) {
              previousDiff = formatTimeDiff(
                totalTimeSeconds - timeStringToSeconds(rows[idx - 1].total_time)
              );
            }
            const top3Style =
              participant.position <= 3 ? 'bg-muted/30 border-l-2 border-l-primary/60' : '';

            return (
              <TableRow key={participant.participant_id} className={top3Style}>
                <TableCell>
                  <Badge variant={getPositionVariant(participant.position)}>{participant.position}</Badge>
                </TableCell>
                <TableCell>
                  <div>
                    <div className="font-medium">{participant.driver_name}</div>
                    {participant.team_name ? (
                      <div className="text-muted-foreground text-sm">{participant.team_name}</div>
                    ) : null}
                  </div>
                </TableCell>
                {showCategoryColumn && (
                  <TableCell>
                    {participant.category_id && categoryNameById[participant.category_id] ? (
                      <Badge variant="outline" className="whitespace-nowrap">
                        {categoryNameById[participant.category_id]}
                      </Badge>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                )}
                <TableCell className="max-w-[220px]">{participant.vehicle_info}</TableCell>
                <TableCell className="tabular-nums text-muted-foreground">
                  {participant.rounds_completed}/{competition.rounds}
                </TableCell>
                <TableCell>{renderGeneralTotalCell(participant)}</TableCell>
                {rules.length > 0 && hasPowerStageRules && (
                  <TableCell className="tabular-nums text-muted-foreground">
                    {(participant.power_stage_points || 0) > 0
                      ? participant.power_stage_points
                      : '—'}
                  </TableCell>
                )}
                {rules.length > 0 && (
                  <TableCell className="tabular-nums font-medium">{participant.points || 0}</TableCell>
                )}
                {showGeneralExtraColumns && (
                  <>
                    <TableCell className="tabular-nums">{formatTime(participant.best_lap_time)}</TableCell>
                    <TableCell className="tabular-nums">{leaderDiff}</TableCell>
                    <TableCell className="tabular-nums">{previousDiff}</TableCell>
                  </>
                )}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );

  return (
    <div className="space-y-6 py-6">
      <Card className="competition-status-header overflow-hidden">
        <CardContent className="pt-6 pb-6">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-6">
            <div className="text-center md:text-left">
              <h1 className="text-2xl md:text-3xl font-bold mb-3">{competition.name}</h1>
              <div className="flex flex-wrap justify-center md:justify-start gap-2 mb-3">
                <Badge variant={isCompleted ? 'secondary' : 'default'} className="text-sm px-3 py-1">
                  {isCompleted ? (
                    <>
                      <Check className="size-4 mr-1" /> Finalizada
                    </>
                  ) : (
                    <>
                      <Clock className="size-4 mr-1" /> En Curso
                    </>
                  )}
                </Badge>
                {competition.circuit_name && (
                  <Badge variant="secondary" className="text-sm px-3 py-1">
                    <Route className="size-4 mr-1" />
                    {competition.circuit_name}
                  </Badge>
                )}
              </div>
              {competition.event_date || competition.location ? (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                  {competition.event_date && (
                    <span className="flex items-center gap-1.5">
                      <CalendarClock className="size-4" />
                      {formatCompetitionEventDate(competition, i18n.language)}
                    </span>
                  )}
                  {competition.location && (
                    <span className="flex items-center gap-1.5">
                      <MapPin className="size-4" />
                      {competition.location}
                    </span>
                  )}
                </div>
              ) : (
                <p className="text-muted-foreground text-sm">{t('publicStatusPage.createdOn', { date: formatDate(competition.created_at) })}</p>
              )}
            </div>
            <div className="flex justify-center">
              <div className="text-center">
                <Trophy className="size-12 text-primary mb-2" />
                <p className="text-sm font-medium">{t('publicStatusPage.publicCompetition')}</p>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <ResponsiveTabsNav
          value={activeTab}
          onValueChange={setActiveTab}
          options={statusTabOptions}
          listClassName="max-w-xl sm:grid-cols-3"
          mobileLabel={t('detail.sectionLabel')}
        />

        <TabsContent value="summary" className="space-y-6 mt-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {[
              { icon: Users, label: t('timingsPage.progress.participants'), value: status.participants_count },
              { icon: Flag, label: t('timingsPage.cols.rounds'), value: competition.rounds },
              { icon: Clock, label: t('timingsPage.progress.timings'), value: status.times_registered },
              { icon: Star, label: t('publicStatusPage.progress'), value: `${status.progress_percentage}%` },
            ].map(({ icon: Icon, label, value }) => (
              <Card key={label} className="text-center">
                <CardContent className="pt-6">
                  <Icon className="size-8 mx-auto mb-2 text-primary" />
                  <h4 className="text-2xl font-bold">{value}</h4>
                  <p className="text-sm text-muted-foreground">{label}</p>
                </CardContent>
              </Card>
            ))}
          </div>

          <Card>
            <CardContent className="pt-6">
              <div className="flex justify-between items-center mb-2">
                <h5 className="font-semibold">{t('timingsPage.progress.title')}</h5>
                <span className="text-muted-foreground text-sm">
                  {t('publicStatusPage.timingsOf', { done: status.times_registered, total: status.total_required_times })}
                </span>
              </div>
              <div className="h-2 rounded-full bg-muted overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${isCompleted ? 'bg-green-500' : 'bg-primary'}`}
                  style={{ width: `${status.progress_percentage}%` }}
                />
              </div>
              <p className="text-sm text-muted-foreground mt-2">
                {isCompleted ? t('timingsPage.completeTitle') : t('publicStatusPage.remaining', { count: status.times_remaining })}
              </p>
            </CardContent>
          </Card>

          {global_best_lap && (
            <Card className="global-best-lap">
              <CardContent className="pt-6 text-center">
                <Trophy className="size-10 mx-auto mb-2 text-primary" />
                <h4 className="font-semibold mb-2">{t('publicStatusPage.globalBestLap')}</h4>
                <div className="text-2xl font-bold text-primary mb-2">{formatTime(global_best_lap.time)}</div>
                <p className="text-muted-foreground">
                  {t('publicStatusPage.by')} <strong>{global_best_lap.driver}</strong>
                </p>
              </CardContent>
            </Card>
          )}

          <div className="rounded-lg border bg-card">
            <button
              type="button"
              className="flex w-full items-center justify-between gap-3 p-4 text-left font-semibold hover:bg-muted/60 transition-colors"
              onClick={() => setParticipantDetailsOpen((v) => !v)}
              aria-expanded={participantDetailsOpen}
            >
              <span className="flex items-center gap-2">
                <Users className="size-5 shrink-0" />
                {t('publicStatusPage.participantsLaps')}
              </span>
              {participantDetailsOpen ? (
                <ChevronDown className="size-5 shrink-0 text-muted-foreground" aria-hidden />
              ) : (
                <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
              )}
            </button>
            {participantDetailsOpen && participants.length > 0 && (
              <div className="border-t px-4 pb-4 pt-2">
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {participants.map((participant) => {
                    const totalTimeSeconds = timeStringToSeconds(participant.total_time);
                    const penalty = Number(participant.penalty_seconds) || 0;
                    const progress = (participant.rounds_completed / competition.rounds) * 100;
                    return (
                      <Card key={participant.participant_id} className="participant-detail-card">
                        <CardContent className="pt-4">
                          <div className="flex justify-between items-start mb-3">
                            <div>
                              <h6 className="font-semibold">{participant.driver_name}</h6>
                              <p className="text-sm text-muted-foreground">{participant.vehicle_info}</p>
                            </div>
                            <Badge variant={getPositionVariant(participant.position)}>{participant.position}º</Badge>
                          </div>
                          <div className="mb-3">
                            <div className="flex justify-between text-sm text-muted-foreground mb-1">
                              <span>{t('publicStatusPage.progressLabel')}</span>
                              <span>
                                {participant.rounds_completed}/{competition.rounds}
                              </span>
                            </div>
                            <div className="h-2 rounded-full bg-muted overflow-hidden">
                              <div
                                className={`h-full rounded-full ${participant.rounds_completed >= competition.rounds ? 'bg-green-500' : 'bg-primary'}`}
                                style={{ width: `${progress}%` }}
                              />
                            </div>
                          </div>
                          <div className="grid grid-cols-2 gap-4 text-center">
                            <div>
                              <div className="font-semibold text-primary">{formatTime(participant.best_lap_time)}</div>
                              <small className="text-muted-foreground">{t('publicStatusPage.bestLapShort')}</small>
                            </div>
                            <div>
                              <div className="font-semibold">
                                {penalty > 0 ? (
                                  <span
                                    title={`Original: ${secondsToTimeString(totalTimeSeconds)}`}
                                    className="cursor-help"
                                  >
                                    {participant.total_time}{' '}
                                    <AlertTriangle className="inline size-3.5 align-middle text-amber-600" aria-hidden />
                                  </span>
                                ) : (
                                  participant.total_time
                                )}
                              </div>
                              <small className="text-muted-foreground">{t('timingsPage.cols.total')}</small>
                            </div>
                          </div>
                          {participant.timings?.length > 0 && (
                            <div className="mt-3">
                              <small className="text-muted-foreground block mb-2">{t('publicStatusPage.timesPerRound')}</small>
                              <div className="grid grid-cols-2 gap-2">
                                {participant.timings.map((timing) => (
                                  <button
                                    key={timing.id}
                                    type="button"
                                    className="round-timing-chip rounded border border-border bg-muted/40 p-2 text-center transition-colors hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    onClick={() =>
                                      setRoundDetail({ driverName: participant.driver_name, timing })
                                    }
                                    aria-label={t('publicStatusPage.roundDetailAria', { n: timing.round_number, name: participant.driver_name })}
                                  >
                                    <small className="font-semibold block">R{timing.round_number}</small>
                                    <small className="text-muted-foreground">
                                      {timing.did_not_participate ? (
                                        <span className="text-muted-foreground">NP</span>
                                      ) : Number(timing.penalty_seconds) > 0 ? (
                                        <span title={roundPenaltyTitle(timing)} className="cursor-help">
                                          {roundChipLabel(timing)}{' '}
                                          <AlertTriangle className="inline size-3.5 align-middle text-amber-600" aria-hidden />
                                        </span>
                                      ) : (
                                        roundChipLabel(timing)
                                      )}
                                    </small>
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {competitionData.best_time_ties_message && (
            <Alert variant="destructive">
              <AlertDescription>
                {competitionData.best_time_ties_message}
                {competitionData.best_time_ties?.length > 0 && (
                  <ul className="mt-2 list-disc list-inside">
                    {competitionData.best_time_ties.map((tie) => (
                      <li key={tie.round}>
                        {t('publicStatusPage.tie', { n: tie.round, time: tie.time })}
                      </li>
                    ))}
                  </ul>
                )}
              </AlertDescription>
            </Alert>
          )}
        </TabsContent>

        <TabsContent value="general" className="space-y-4 mt-6">
          <Card>
            <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <h5 className="font-semibold flex items-center gap-2">
                <Trophy className="size-5" />
                {generalClassificationTitle}
              </h5>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={handlePresentationMode}>
                  <Tv className="size-4 mr-1" />
                  {t('publicStatusPage.presentationMode')}
                </Button>
                {isCompleted && (
                  <>
                    <Button variant="outline" size="sm" onClick={handleExportCsv}>
                      <FileSpreadsheet className="size-4 mr-1" />
                      CSV
                    </Button>
                    <Button variant="outline" size="sm" onClick={handleExportPdf}>
                      <FileText className="size-4 mr-1" />
                      PDF
                    </Button>
                    <Button variant="outline" size="sm" onClick={handleExportXlsx}>
                      <Table2 className="size-4 mr-1" />
                      Excel
                    </Button>
                    <Button variant="outline" size="sm" onClick={handleExportSocial}>
                      <Share2 className="size-4 mr-1" />
                      {t('export.formats.social')}
                    </Button>
                  </>
                )}
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {hasCategoryRules && categoryRankings.length > 0 && (
                <Tabs value={activeClassificationTab} onValueChange={setActiveClassificationTab}>
                  <TabsList className="flex h-auto min-h-9 w-full flex-wrap gap-1">
                    <TabsTrigger value="general" className="text-xs sm:text-sm">
                      {t('timingsPage.classification.general')}
                    </TabsTrigger>
                    {categoryRankings.map((ranking) => (
                      <TabsTrigger
                        key={ranking.category_id}
                        value={ranking.category_id}
                        className="text-xs sm:text-sm"
                      >
                        {ranking.category_name}
                      </TabsTrigger>
                    ))}
                  </TabsList>
                </Tabs>
              )}
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant={showGeneralExtraColumns ? 'secondary' : 'outline'}
                  size="sm"
                  onClick={() => setShowGeneralExtraColumns((v) => !v)}
                >
                  {showGeneralExtraColumns ? t('publicStatusPage.hideColumns') : t('publicStatusPage.moreColumns')}
                </Button>
              </div>
              {displayedGeneralParticipants.length > 0 ? (
                renderGeneralClassificationTable(displayedGeneralParticipants)
              ) : (
                <div className="text-center py-8">
                  <p className="text-muted-foreground">{t('publicStatusPage.noParticipants')}</p>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="round" className="space-y-4 mt-6">
          <Card>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h5 className="font-semibold flex items-center gap-2 mb-2">
                  <Flag className="size-5" />
                  {t('publicStatusPage.roundTitle')}
                </h5>
                <label htmlFor="round-select" className="sr-only">
                  {t('publicStatusPage.selectRound')}
                </label>
                <select
                  id="round-select"
                  className="flex h-10 w-full max-w-xs rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  value={selectedRound}
                  onChange={(e) => setSelectedRound(Number(e.target.value))}
                >
                  {Array.from({ length: competition.rounds }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>
                      {t('timingsPage.roundTitle', { n })}
                    </option>
                  ))}
                </select>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {!roundBoard.isComplete && (
                <Alert>
                  <AlertDescription>
                    {t('publicStatusPage.roundIncomplete')}
                  </AlertDescription>
                </Alert>
              )}
              {participants.length === 0 ? (
                <p className="text-muted-foreground text-center py-8">{t('publicStatusPage.noParticipants')}</p>
              ) : roundBoard.rows.length === 0 ? (
                <p className="text-muted-foreground text-center py-8">{t('publicStatusPage.noRoundData')}</p>
              ) : (
                <div className="overflow-x-auto rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-16">Pos.</TableHead>
                        <TableHead>{t('timingsPage.cols.driver')}</TableHead>
                        <TableHead className="tabular-nums">{t('timingsPage.cols.total')}</TableHead>
                        <TableHead className="tabular-nums">Dif.</TableHead>
                        <TableHead className="tabular-nums">{t('timingsPage.cols.bestLap')}</TableHead>
                        <TableHead className="tabular-nums text-right">{t('timingsPage.cols.laps')}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {roundBoard.rows.map((row) => {
                        const top3 =
                          row.kind === 'raced' && row.position <= 3
                            ? 'bg-muted/30 border-l-2 border-l-primary/60'
                            : '';

                        let posDisplay;
                        if (row.kind === 'raced') {
                          posDisplay = <Badge variant={getPositionVariant(row.position)}>{row.position}</Badge>;
                        } else if (row.kind === 'np') {
                          posDisplay = (
                            <Badge variant="secondary" className="font-normal">
                              NP
                            </Badge>
                          );
                        } else {
                          posDisplay = <span className="text-muted-foreground">—</span>;
                        }

                        let totalCell;
                        let difCell = <span className="text-muted-foreground">—</span>;
                        let lapsCell = '—';

                        if (row.kind === 'missing') {
                          totalCell = (
                            <span className="text-muted-foreground tabular-nums">{ROUND_TIME_PLACEHOLDER}</span>
                          );
                        } else if (row.kind === 'np') {
                          totalCell = (
                            <span className="text-muted-foreground tabular-nums">{ROUND_TIME_PLACEHOLDER}</span>
                          );
                        } else {
                          const tm = row.timing;
                          const penalty = Number(tm?.penalty_seconds) || 0;
                          const adjSec = timingAdjustedSeconds(tm);
                          totalCell =
                            penalty > 0 ? (
                              <span
                                title={t('timingsPage.penaltyTooltip', { base: tm.total_time, penalty: penalty.toFixed(3) })}
                                className="cursor-help tabular-nums inline-flex items-center gap-1"
                              >
                                {secondsToTimeString(adjSec)}
                                <AlertTriangle className="size-3.5 shrink-0 text-amber-600" aria-hidden />
                              </span>
                            ) : (
                              <span className="tabular-nums">{t?.total_time || '—'}</span>
                            );
                          if (row.position === 1) {
                            difCell = <span className="tabular-nums">—</span>;
                          } else if (row.leaderGapSeconds != null && Number.isFinite(row.leaderGapSeconds)) {
                            difCell = (
                              <span className="tabular-nums">{formatTimeDiff(row.leaderGapSeconds)}</span>
                            );
                          }
                          lapsCell = row.timing?.laps ?? '—';
                        }

                        const bestDisp =
                          row.kind === 'raced' ? roundRowBestLapDisplay(row.timing) : ROUND_TIME_PLACEHOLDER;

                        return (
                          <TableRow key={row.participant.participant_id + String(row.kind)} className={top3}>
                            <TableCell>{posDisplay}</TableCell>
                            <TableCell>
                              <div>
                                <div className="font-medium">{row.participant.driver_name}</div>
                                {row.participant.team_name ? (
                                  <div className="text-muted-foreground text-sm">{row.participant.team_name}</div>
                                ) : null}
                              </div>
                            </TableCell>
                            <TableCell>{totalCell}</TableCell>
                            <TableCell>{difCell}</TableCell>
                            <TableCell className="tabular-nums">{bestDisp}</TableCell>
                            <TableCell className="tabular-nums text-right">{lapsCell}</TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={!!roundDetail} onOpenChange={(open) => !open && setRoundDetail(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {roundDetail ? t('publicStatusPage.roundDetailTitle', { n: roundDetail.timing.round_number, name: roundDetail.driverName }) : ''}
            </DialogTitle>
            <DialogDescription className="sr-only">{t('publicStatusPage.roundDetailSr')}</DialogDescription>
          </DialogHeader>
          {roundDetail && (
            <div className="space-y-3 text-sm">
              {roundDetail.timing.did_not_participate ? (
                <Badge variant="secondary" className="bg-muted text-muted-foreground">
                  {t('timingsPage.npLong')}
                </Badge>
              ) : (
                <dl className="grid gap-2">
                  <div className="flex justify-between gap-4">
                    <dt className="text-muted-foreground">{t('timingsPage.cols.bestLap')}</dt>
                    <dd className="font-medium tabular-nums">{formatTime(roundDetail.timing.best_lap_time)}</dd>
                  </div>
                  {Number(roundDetail.timing.penalty_seconds) > 0 ? (
                    <>
                      <div className="flex justify-between gap-4">
                        <dt className="text-muted-foreground">{t('publicStatusPage.timeNoPenalty')}</dt>
                        <dd className="font-medium tabular-nums">{formatTime(roundDetail.timing.total_time)}</dd>
                      </div>
                      <div className="flex justify-between gap-4">
                        <dt className="text-muted-foreground">{t('publicStatusPage.penalty')}</dt>
                        <dd className="font-medium tabular-nums text-amber-700 dark:text-amber-500">
                          +{Number(roundDetail.timing.penalty_seconds).toFixed(3)} s
                        </dd>
                      </div>
                      <div className="flex justify-between gap-4 border-t border-border pt-2 mt-1">
                        <dt className="text-muted-foreground font-medium">{t('timingsPage.cols.totalTime')}</dt>
                        <dd className="font-semibold tabular-nums">
                          <span className="inline-flex items-center gap-1">
                            {secondsToTimeString(roundTotalAdjustedSeconds(roundDetail.timing))}
                            <AlertTriangle className="size-3.5 shrink-0 text-amber-600" aria-hidden />
                          </span>
                        </dd>
                      </div>
                    </>
                  ) : (
                    <div className="flex justify-between gap-4">
                      <dt className="text-muted-foreground">{t('timingsPage.cols.totalTime')}</dt>
                      <dd className="font-medium tabular-nums">{formatTime(roundDetail.timing.total_time)}</dd>
                    </div>
                  )}
                  <div className="flex justify-between gap-4">
                    <dt className="text-muted-foreground">{t('publicStatusPage.average')}</dt>
                    <dd className="font-medium tabular-nums">{formatTime(roundDetail.timing.average_time)}</dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-muted-foreground">{t('timingsPage.cols.laps')}</dt>
                    <dd className="font-medium">{roundDetail.timing.laps ?? '—'}</dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-muted-foreground">{t('timingsPage.form.lane')}</dt>
                    <dd className="font-medium">{roundDetail.timing.lane ?? '—'}</dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-muted-foreground">{t('publicStatusPage.date')}</dt>
                    <dd className="font-medium">
                      {roundDetail.timing.timing_date ? formatDate(roundDetail.timing.timing_date) : '—'}
                    </dd>
                  </div>
                  {roundDetail.timing.driver ? (
                    <div className="flex justify-between gap-4">
                      <dt className="text-muted-foreground">{t('publicStatusPage.driverRecord')}</dt>
                      <dd className="font-medium text-right break-words">{roundDetail.timing.driver}</dd>
                    </div>
                  ) : null}
                  {roundDetail.timing.circuit ? (
                    <div className="flex justify-between gap-4">
                      <dt className="text-muted-foreground">{t('publicStatusPage.circuitRecord')}</dt>
                      <dd className="font-medium text-right break-words">{roundDetail.timing.circuit}</dd>
                    </div>
                  ) : null}
                </dl>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setRoundDetail(null)}>
              {t('publicStatusPage.close')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default CompetitionStatus;
