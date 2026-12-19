import React, { useCallback, useEffect, useState } from 'react';
import { useParams, useSearchParams, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';
import axios from '../lib/axios';
import { Button } from '../components/ui/button';
import { Alert, AlertDescription } from '../components/ui/alert';
import CompetitionDetailHeader from '../components/CompetitionDetailHeader';
import CompetitionParticipants from './CompetitionParticipants';
import CompetitionTimings from './CompetitionTimings';
import ReadinessChecklist from '../components/competition/ReadinessChecklist';
import CompetitionSettings from '../components/competition/settings/CompetitionSettings';
import { useAuth } from '../context/AuthContext';
import { isLicenseAdminUser } from '../lib/licenseAdmin';
import { resolveCompetitionSection } from '../utils/competitionRoutes';

const CompetitionDetail = () => {
  const { id: competitionId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { t } = useTranslation('competitions');
  const { user } = useAuth();

  const [competition, setCompetition] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const canManage = Boolean(
    (user?.id && competition?.organizer === user.id) || isLicenseAdminUser(user),
  );
  const status = competition?.status || 'published';
  const sectionParam = searchParams.get('section');
  const defaultSection =
    competition?.viewer_role === 'participant'
      ? 'results'
      : status === 'running'
        ? 'race'
        : status === 'closed'
          ? 'results'
          : 'setup';
  let section = sectionParam ? resolveCompetitionSection(sectionParam) : defaultSection;
  if (section === 'settings' && !canManage) section = 'setup';

  /** Primera carga con spinner; las siguientes en segundo plano para no desmontar la pantalla. */
  const loadCompetition = useCallback(async ({ silent = false } = {}) => {
    if (!competitionId) return;
    try {
      if (!silent) setLoading(true);
      setError(null);
      const { data } = await axios.get(`/competitions/${competitionId}`);
      setCompetition(data);
    } catch (err) {
      console.error(err);
      setError(err.response?.data?.error || t('detail.loadError'));
      if (!silent) setCompetition(null);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [competitionId, t]);

  const refresh = useCallback(() => loadCompetition({ silent: true }), [loadCompetition]);

  useEffect(() => {
    loadCompetition();
  }, [loadCompetition]);

  const onSectionChange = (value, tabOverride) => {
    const tab = tabOverride ?? searchParams.get('tab');
    const next = { section: value };
    if (value === 'setup' && tab) next.tab = tab;
    setSearchParams(next, { replace: !tabOverride });
  };

  const onReadinessNavigate = (target) => {
    if (target?.section) onSectionChange(target.section);
    else if (target?.tab) onSectionChange('setup', target.tab);
  };

  if (loading) {
    return (
      <div className="flex justify-center items-center min-h-[40vh]">
        <Loader2 className="size-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (error || !competition) {
    return (
      <div className="space-y-4">
        <Button variant="ghost" className="gap-2" onClick={() => navigate('/competitions')}>
          {t('detail.back')}
        </Button>
        <Alert variant="destructive">
          <AlertDescription>{error || t('detail.notFound')}</AlertDescription>
        </Alert>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <CompetitionDetailHeader
        competition={competition}
        competitionId={competitionId}
        section={section}
        onSectionChange={onSectionChange}
        onRefresh={refresh}
      />

      {section === 'setup' && (
        <>
          {canManage && (status === 'draft' || status === 'published') && (
            <ReadinessChecklist
              competition={competition}
              competitionId={competitionId}
              onNavigate={onReadinessNavigate}
              onChanged={refresh}
            />
          )}
          <CompetitionParticipants
            onCompetitionChange={refresh}
            hideSummary={canManage && (status === 'draft' || status === 'published')}
          />
        </>
      )}
      {section === 'race' && <CompetitionTimings key="race" mode="race" onStatusChange={refresh} />}
      {section === 'results' && <CompetitionTimings key="results" mode="results" onStatusChange={refresh} />}
      {section === 'settings' && <CompetitionSettings competition={competition} onSaved={refresh} />}
    </div>
  );
};

export default CompetitionDetail;
