import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  Link2,
  Lock,
  MoreVertical,
  Settings,
  Smartphone,
  Timer,
  Trophy,
  Tv,
  Undo2,
  MapPin,
  CalendarClock,
  Copy,
} from 'lucide-react';
import DuplicateCompetitionDialog from './competition/DuplicateCompetitionDialog';
import { formatCompetitionEventDate } from '../utils/competitionEventInfo';
import { useAuth } from '../context/AuthContext';
import { isLicenseAdminUser } from '../lib/licenseAdmin';
import { Button } from './ui/button';
import { Badge } from './ui/badge';
import { Tabs, TabsList, TabsTrigger } from './ui/tabs';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';
import CompetitionStatusActions, {
  SECONDARY_ACTION,
  useStatusAction,
} from './competition/CompetitionStatusActions';
import CompetitionStatusBadge from './CompetitionStatusBadge';
import { toast } from 'sonner';
import { buildCompetitionSectionOptions } from '../constants/competitionSections';
import LeagueTimingSyncDialog from './league/LeagueTimingSyncDialog';

function absoluteUrl(path) {
  return `${window.location.origin}${path}`;
}

const CompetitionDetailHeader = ({ competition, competitionId, section, onSectionChange, onRefresh }) => {
  const { t, i18n } = useTranslation('competitions');
  const { t: tLeagues } = useTranslation('leagues');
  const navigate = useNavigate();
  const { user } = useAuth();
  const [timingSyncOpen, setTimingSyncOpen] = useState(false);
  const [duplicateOpen, setDuplicateOpen] = useState(false);

  const canUseOrganizerTools = Boolean(
    (user?.id && competition?.organizer === user.id) || isLicenseAdminUser(user),
  );
  const effectiveStatus = competition?.status || 'published';
  const sectionOptions = buildCompetitionSectionOptions(t);
  const secondary = useStatusAction({
    competitionId,
    actionKey: SECONDARY_ACTION[effectiveStatus],
    onChanged: () => onRefresh?.(),
  });

  // "Cerrar" es destructivo: en móvil va dentro del menú en lugar de un botón a todo el ancho.
  const primaryIsClose = effectiveStatus === 'running';
  const closeAction = useStatusAction({
    competitionId,
    actionKey: canUseOrganizerTools && primaryIsClose ? 'close' : null,
    onChanged: () => onRefresh?.(),
  });

  if (!competition) return null;

  const slug = competition.public_slug;
  const signupUrl = slug ? absoluteUrl(`/competitions/signup/${slug}`) : null;
  const statusUrl = slug ? absoluteUrl(`/competitions/status/${slug}`) : null;
  const tvUrl = slug ? absoluteUrl(`/competitions/presentation/${slug}?tv=1`) : null;

  const copy = (url, okKey) => {
    if (!url) return;
    navigator.clipboard?.writeText(url).then(
      () => toast.success(t(okKey)),
      () => toast.error(t('detail.signupLinkCopyError')),
    );
  };
  const open = (url) => url && window.open(url, '_blank', 'noopener,noreferrer');

  // En Preparación, publicar y empezar viven en la lista "Lista para empezar".
  const hasReadinessCard = section === 'setup' && (effectiveStatus === 'draft' || effectiveStatus === 'published');
  const showPrimary = canUseOrganizerTools && !hasReadinessCard;
  const isSettings = section === 'settings';

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3">
        <Button
          variant="outline"
          size="icon"
          className="shrink-0"
          onClick={() => (isSettings ? onSectionChange('setup') : navigate('/competitions'))}
        >
          <ArrowLeft className="size-4" />
          <span className="sr-only">{isSettings ? t('settings.back') : t('detail.back')}</span>
        </Button>
        <div className="min-w-0 flex-1">
          <h1 className="text-xl sm:text-2xl font-bold leading-tight break-words">
            {isSettings ? t('settings.title') : competition.name}
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            {isSettings ? (
              <span className="text-sm text-muted-foreground">{competition.name}</span>
            ) : (
              <>
                <CompetitionStatusBadge status={competition.status} />
                {competition.league && (
                  <Link to={`/leagues/${competition.league.id}`}>
                    <Badge variant="secondary" className="hover:bg-secondary/80">
                      {t('detail.leagueBadge', { name: competition.league.name })}
                    </Badge>
                  </Link>
                )}
                {competition.event_date && (
                  <span className="flex items-center gap-1 text-sm text-muted-foreground">
                    <CalendarClock className="size-3.5" />
                    {formatCompetitionEventDate(competition, i18n.language)}
                  </span>
                )}
                {competition.location && (
                  <span className="flex min-w-0 items-center gap-1 text-sm text-muted-foreground">
                    <MapPin className="size-3.5 shrink-0" />
                    <span className="truncate">{competition.location}</span>
                  </span>
                )}
              </>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {showPrimary && !isSettings && (
            <CompetitionStatusActions
              competitionId={competitionId}
              status={effectiveStatus}
              onChanged={() => onRefresh?.()}
              className="hidden sm:inline-flex"
            />
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="icon" aria-label={t('detail.menu.label')}>
                <MoreVertical className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              {slug && (
                <>
                  <DropdownMenuLabel>{t('detail.menu.share')}</DropdownMenuLabel>
                  {canUseOrganizerTools ? (
                    <DropdownMenuItem onSelect={() => copy(signupUrl, 'detail.signupLinkCopied')}>
                      <Link2 className="size-4" />
                      {t('detail.menu.copySignup')}
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem onSelect={() => open(signupUrl)}>
                      <Link2 className="size-4" />
                      {t('detail.openSignup')}
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem onSelect={() => copy(statusUrl, 'detail.menu.statusCopied')}>
                    <Trophy className="size-4" />
                    {t('detail.menu.copyStatus')}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => open(tvUrl)}>
                    <Tv className="size-4" />
                    {t('detail.menu.openTv')}
                  </DropdownMenuItem>
                </>
              )}
              {canUseOrganizerTools && (
                <>
                  {slug && <DropdownMenuSeparator />}
                  <DropdownMenuLabel>{t('detail.menu.organize')}</DropdownMenuLabel>
                  <DropdownMenuItem onSelect={() => navigate(`/competitions/${competitionId}/referee`)}>
                    <Smartphone className="size-4" />
                    {t('timingsPage.refereeMode')}
                  </DropdownMenuItem>
                  {competition.league?.id ? (
                    <DropdownMenuItem
                      onSelect={() => setTimingSyncOpen(true)}
                      data-testid="competition-timing-sync-cta"
                    >
                      <Timer className="size-4" />
                      {t('detail.timingSyncCta')}
                    </DropdownMenuItem>
                  ) : null}
                  <DropdownMenuItem onSelect={() => onSectionChange('settings')}>
                    <Settings className="size-4" />
                    {t('settings.title')}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setDuplicateOpen(true)}>
                    <Copy className="size-4" />
                    {t('duplicate.menu')}
                  </DropdownMenuItem>
                  {closeAction.action && (
                    <>
                      <DropdownMenuSeparator className="sm:hidden" />
                      <DropdownMenuItem
                        className="text-destructive focus:text-destructive sm:hidden"
                        onSelect={closeAction.openDialog}
                      >
                        <Lock className="size-4" />
                        {t('detail.close')}
                      </DropdownMenuItem>
                    </>
                  )}
                  {secondary.action && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onSelect={secondary.openDialog}>
                        <Undo2 className="size-4" />
                        {t(`detail.${SECONDARY_ACTION[effectiveStatus]}`)}
                      </DropdownMenuItem>
                    </>
                  )}
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {showPrimary && !isSettings && !primaryIsClose && (
        <CompetitionStatusActions
          competitionId={competitionId}
          status={effectiveStatus}
          onChanged={() => onRefresh?.()}
          size="default"
          className="w-full sm:hidden"
        />
      )}

      {!isSettings && (
        <Tabs value={section} onValueChange={onSectionChange} className="w-full">
          <TabsList className="grid w-full max-w-lg grid-cols-3" aria-label={t('detail.sectionLabel')}>
            {sectionOptions.map((opt) => (
              <TabsTrigger key={opt.value} value={opt.value} className="gap-1.5 px-2">
                {opt.trigger}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      )}

      {secondary.dialog}
      {closeAction.dialog}
      {canUseOrganizerTools && (
        <DuplicateCompetitionDialog
          competition={{ ...competition, id: competitionId }}
          open={duplicateOpen}
          onOpenChange={setDuplicateOpen}
        />
      )}

      {competition.league?.id ? (
        <LeagueTimingSyncDialog
          open={timingSyncOpen}
          onOpenChange={setTimingSyncOpen}
          leagueId={competition.league.id}
          competitionId={competitionId}
          competitionName={competition.name}
          onApplied={(result) => {
            const matched = result.matched_count || 0;
            toast.success(tLeagues('timingSync.applied', { matched }));
            if (result.skipped_override_count) {
              toast.info(tLeagues('timingSync.appliedOverrides', { count: result.skipped_override_count }));
            }
            onRefresh?.();
          }}
        />
      ) : null}
    </div>
  );
};

export default CompetitionDetailHeader;
