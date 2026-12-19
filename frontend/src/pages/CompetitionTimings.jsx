import React, { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Plus, Smartphone, Trophy, Users } from 'lucide-react';
import { toast } from 'sonner';
import axios from '../lib/axios';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Alert, AlertDescription, AlertTitle } from '../components/ui/alert';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs';
import { TooltipProvider } from '../components/ui/tooltip';
import { Spinner } from '../components/ui/spinner';
import ConfirmDialog from '../components/competition/ConfirmDialog';
import LiveEventHubLinks from '../components/LiveEventHubLinks';
import { competitionDetailPath } from '../utils/competitionRoutes';
import useCompetitionTimingsData from '../components/competition/timings/useCompetitionTimingsData';
import RoundsView from '../components/competition/timings/RoundsView';
import ParticipantsView from '../components/competition/timings/ParticipantsView';
import ClassificationView from '../components/competition/timings/ClassificationView';
import TimingFormDialog from '../components/competition/timings/TimingFormDialog';
import PenaltyDialog from '../components/competition/timings/PenaltyDialog';
import RefereeLinkCard from '../components/competition/timings/RefereeLinkCard';
import ExportButtons from '../components/competition/timings/ExportButtons';
import NextPilotCard from '../components/competition/timings/NextPilotCard';
import RoundGrid from '../components/competition/timings/RoundGrid';
import CompetitionStatusActions from '../components/competition/CompetitionStatusActions';

/**
 * Secciones "Carrera" (mode="race") y "Resultados" (mode="results") del detalle de competición.
 */
const CompetitionTimings = ({ mode = 'race', onStatusChange }) => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { t } = useTranslation('competitions');
  const data = useCompetitionTimingsData(id);
  const { competition, participants, loading, error, canUseOrganizerTools, isComplete, isClosed, reload } = data;

  const isResults = mode === 'results';
  const [activeTab, setActiveTab] = useState('grid');
  const [formTarget, setFormTarget] = useState(null);
  const [penaltyTiming, setPenaltyTiming] = useState(null);
  const [deleteTiming, setDeleteTiming] = useState(null);

  const tabOptions = [
    { value: 'grid', label: t('race.tabGrid') },
    { value: 'rounds', label: t('timingsPage.tabs.rounds') },
    { value: 'participants', label: t('timingsPage.tabs.participants') },
  ];

  const markNp = async (participantId, roundNumber) => {
    try {
      await axios.post(`/competitions/${id}/timings`, {
        participant_id: participantId,
        round_number: roundNumber,
        did_not_participate: true,
      });
      toast.success(t('timingsPage.markedNp'));
      reload({ silent: true });
    } catch (err) {
      toast.error(err.response?.data?.error || t('timingsPage.markNpError'));
    }
  };

  const confirmDelete = async () => {
    if (!deleteTiming) return;
    try {
      await axios.delete(`/competitions/${id}/timings/${deleteTiming.id}`);
      setDeleteTiming(null);
      reload({ silent: true });
    } catch (err) {
      toast.error(err.response?.data?.error || t('timingsPage.deleteError'));
    }
  };

  if (loading) {
    return (
      <div className="mt-4 flex flex-col items-center justify-center gap-3">
        <Spinner className="size-8" />
        <p className="text-muted-foreground">{t('timingsPage.loading')}</p>
      </div>
    );
  }

  if (error) {
    return (
      <Alert variant="destructive">
        <AlertTriangle className="size-4" />
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    );
  }

  if (competition && participants.length === 0) {
    return (
      <div className="max-w-4xl mx-auto">
        <Alert>
          <Users className="size-4" />
          <AlertTitle>{t('timingsPage.empty.title')}</AlertTitle>
          <AlertDescription className="space-y-3">
            <p>{canUseOrganizerTools ? t('timingsPage.empty.organizer') : t('timingsPage.empty.member')}</p>
            {canUseOrganizerTools && (
              <Button size="sm" onClick={() => navigate(competitionDetailPath(id, { section: 'setup' }))}>
                <Users className="size-4" />
                {t('timingsPage.empty.addParticipants')}
              </Button>
            )}
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  const canRegister = canUseOrganizerTools && !isClosed && !isComplete;

  return (
    <TooltipProvider>
      <div className="max-w-7xl mx-auto space-y-4">
        {data.isAdminDebug && (
          <Alert>
            <AlertDescription>{t('timingsPage.adminDebug')}</AlertDescription>
          </Alert>
        )}
        {isClosed && (
          <Alert variant="destructive">
            <AlertDescription>{t('timingsPage.closedAlert')}</AlertDescription>
          </Alert>
        )}

        {isResults ? (
          <>
            {isComplete ? (
              <Alert className="border-green-200 bg-green-50 text-green-900 dark:border-green-800 dark:bg-green-950 dark:text-green-100">
                <Trophy className="size-5" />
                <AlertTitle>{t('timingsPage.completeTitle')}</AlertTitle>
                <AlertDescription>{t('timingsPage.completeText')}</AlertDescription>
              </Alert>
            ) : (
              <Alert>
                <AlertTriangle className="size-4" />
                <AlertTitle>{t('race.provisionalTitle')}</AlertTitle>
                <AlertDescription>
                  {t('race.provisionalText', { count: Math.max(0, data.totalRequired - data.timings.length) })}
                </AlertDescription>
              </Alert>
            )}
            <ClassificationView data={data} />
            <ExportButtons
              competition={competition}
              complete={isComplete}
              className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:justify-end"
            />
            {canUseOrganizerTools && competition?.status === 'running' && (
              <div className="space-y-2 border-t pt-4">
                <CompetitionStatusActions
                  competitionId={id}
                  status="running"
                  actionKey="close"
                  label={t('statusActions.close.confirm')}
                  size="default"
                  className="w-full sm:w-auto"
                  onChanged={() => {
                    reload({ silent: true });
                    onStatusChange?.();
                  }}
                />
                <p className="text-xs text-muted-foreground">{t('race.closeHint')}</p>
              </div>
            )}
          </>
        ) : (
          <>
            {canUseOrganizerTools && (
              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => navigate(`/competitions/${id}/referee`)}
                  disabled={participants.length === 0}
                >
                  <Smartphone className="size-4" />
                  {t('timingsPage.refereeMode')}
                </Button>
                <Button variant="outline" onClick={() => setFormTarget({})} disabled={!canRegister}>
                  <Plus className="size-4" />
                  {isComplete ? t('timingsPage.completedButton') : t('timingsPage.registerTiming')}
                  {canRegister && (
                    <Badge variant="secondary" className="ml-1">
                      {t('timingsPage.participantsCount', { count: participants.length })}
                    </Badge>
                  )}
                </Button>
              </div>
            )}

            <NextPilotCard
              data={data}
              canEdit={canUseOrganizerTools && !isComplete}
              onRegister={(preset) => setFormTarget({ preset })}
              onMarkNp={markNp}
            />

            {isComplete && (
              <Alert className="border-green-200 bg-green-50 text-green-900 dark:border-green-800 dark:bg-green-950 dark:text-green-100">
                <Trophy className="size-5" />
                <AlertTitle>{t('timingsPage.completeTitle')}</AlertTitle>
                <AlertDescription>{t('timingsPage.completeRaceText')}</AlertDescription>
              </Alert>
            )}

            <Tabs value={activeTab} onValueChange={setActiveTab}>
              <TabsList className="grid w-full max-w-md grid-cols-3">
                {tabOptions.map((opt) => (
                  <TabsTrigger key={opt.value} value={opt.value}>
                    {opt.label}
                  </TabsTrigger>
                ))}
              </TabsList>
              <TabsContent value="grid" className="mt-4">
                <RoundGrid
                  data={data}
                  canEdit={canUseOrganizerTools}
                  onRegister={(preset) => setFormTarget({ preset })}
                  onEdit={(timing) => setFormTarget({ timing })}
                />
              </TabsContent>
              <TabsContent value="rounds" className="mt-4">
                <RoundsView
                  data={data}
                  canEdit={canUseOrganizerTools}
                  onRegister={(preset) => setFormTarget({ preset })}
                  onMarkNp={markNp}
                  onEdit={(timing) => setFormTarget({ timing })}
                  onPenalty={setPenaltyTiming}
                  onDelete={setDeleteTiming}
                />
              </TabsContent>
              <TabsContent value="participants" className="mt-4">
                <ParticipantsView data={data} />
              </TabsContent>
            </Tabs>

            {canUseOrganizerTools && <RefereeLinkCard competitionId={id} />}
            {canUseOrganizerTools && competition?.public_slug && <LiveEventHubLinks publicSlug={competition.public_slug} />}
          </>
        )}
      </div>

      <TimingFormDialog
        open={Boolean(formTarget)}
        onOpenChange={(open) => !open && setFormTarget(null)}
        target={formTarget}
        data={data}
        onSaved={() => reload({ silent: true })}
      />
      <PenaltyDialog
        timing={penaltyTiming}
        driverName={penaltyTiming ? data.getParticipantName(penaltyTiming.participant_id) : ''}
        onOpenChange={(open) => !open && setPenaltyTiming(null)}
        onSaved={() => reload({ silent: true })}
      />
      <ConfirmDialog
        open={Boolean(deleteTiming)}
        onOpenChange={(open) => !open && setDeleteTiming(null)}
        title={t('timingsPage.deleteConfirm.title')}
        description={t('timingsPage.deleteConfirm.description')}
        confirmLabel={t('timingsPage.deleteConfirm.confirm')}
        destructive
        onConfirm={confirmDelete}
      />
    </TooltipProvider>
  );
};

export default CompetitionTimings;
