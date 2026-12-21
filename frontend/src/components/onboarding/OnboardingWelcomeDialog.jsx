import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  ArrowRight,
  Car,
  Flag,
  MonitorSmartphone,
  Sparkles,
  Timer,
  Trophy,
  Wrench,
  Package,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { cn } from '../../lib/utils';
import { useOnboardingStatus } from '../../context/OnboardingContext';

/** Pantallas de conceptos; la última es la elección de objetivo. */
export const WELCOME_SLIDES = [
  { id: 'welcome', icon: Sparkles },
  { id: 'garage', icon: Car, where: ['garage'] },
  { id: 'modifications', icon: Wrench, where: ['vehicleSheet'] },
  { id: 'sessions', icon: Timer, where: ['circuits', 'newSession'] },
  { id: 'apps', icon: MonitorSmartphone, where: ['profile'] },
  { id: 'goal', icon: Flag },
];

export const WELCOME_GOALS = [
  { id: 'collection', icon: Package, path: '/vehicles/new' },
  { id: 'timing', icon: Timer, path: '/session' },
  { id: 'competitions', icon: Trophy, path: '/competitions' },
];

const CONCEPT_ICONS = [
  { id: 'garage', icon: Car },
  { id: 'modifications', icon: Wrench },
  { id: 'sessions', icon: Timer },
  { id: 'apps', icon: MonitorSmartphone },
];

const OnboardingWelcomeDialog = () => {
  const { t } = useTranslation('onboarding');
  const navigate = useNavigate();
  const { welcomeOpen, setWelcomeOpen, autoOpenWelcome, completeWelcome, loading } = useOnboardingStatus();
  const [index, setIndex] = useState(0);
  const autoOpened = useRef(false);

  useEffect(() => {
    if (!loading && autoOpenWelcome && !autoOpened.current) {
      autoOpened.current = true;
      setWelcomeOpen(true);
    }
  }, [loading, autoOpenWelcome, setWelcomeOpen]);

  useEffect(() => {
    if (welcomeOpen) setIndex(0);
  }, [welcomeOpen]);

  const slide = WELCOME_SLIDES[index];
  const isFirst = index === 0;
  const isGoal = slide.id === 'goal';
  const Icon = slide.icon;

  const handleOpenChange = (open) => {
    if (!open) {
      completeWelcome(null);
    } else {
      setWelcomeOpen(true);
    }
  };

  const chooseGoal = (goal) => {
    completeWelcome(goal.id);
    navigate(goal.path);
  };

  return (
    <Dialog open={welcomeOpen} onOpenChange={handleOpenChange}>
      <DialogContent
        className="max-w-lg gap-0 overflow-hidden p-0"
        data-testid="onboarding-welcome"
        data-slide={slide.id}
      >
        <div className="flex items-center gap-3 border-b bg-primary/5 px-6 py-5">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Icon className="size-5" aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {t('welcome.stepOf', { current: index + 1, total: WELCOME_SLIDES.length })}
            </p>
            <DialogHeader className="space-y-0 text-left">
              <DialogTitle className="text-lg leading-snug">{t(`welcome.slides.${slide.id}.title`)}</DialogTitle>
            </DialogHeader>
          </div>
        </div>

        <div className="space-y-4 px-6 py-5">
          <DialogDescription className="text-sm leading-relaxed text-foreground/90">
            {t(`welcome.slides.${slide.id}.body`)}
          </DialogDescription>

          {slide.id === 'welcome' ? (
            <ul className="grid grid-cols-2 gap-2">
              {CONCEPT_ICONS.map(({ id, icon: ConceptIcon }) => (
                <li key={id} className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm">
                  <ConceptIcon className="size-4 shrink-0 text-primary" aria-hidden />
                  {t(`welcome.concepts.${id}`)}
                </li>
              ))}
            </ul>
          ) : null}

          {slide.id !== 'welcome' && !isGoal ? (
            <p className="rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">
              {t(`welcome.slides.${slide.id}.tip`)}
            </p>
          ) : null}

          {slide.where?.length ? (
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>{t('welcome.whereLabel')}</span>
              {slide.where.map((w) => (
                <Badge key={w} variant="secondary">
                  {t(`welcome.where.${w}`)}
                </Badge>
              ))}
            </div>
          ) : null}

          {isGoal ? (
            <div className="grid gap-2" role="list">
              {WELCOME_GOALS.map((goal) => {
                const GoalIcon = goal.icon;
                return (
                  <button
                    key={goal.id}
                    type="button"
                    role="listitem"
                    onClick={() => chooseGoal(goal)}
                    data-testid={`onboarding-goal-${goal.id}`}
                    className="flex w-full items-start gap-3 rounded-lg border p-3 text-left transition-colors hover:border-primary hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <GoalIcon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium">{t(`welcome.goals.${goal.id}.title`)}</span>
                      <span className="block text-xs text-muted-foreground">
                        {t(`welcome.goals.${goal.id}.body`)}
                      </span>
                    </span>
                  </button>
                );
              })}
              <p className="pt-1 text-xs text-muted-foreground">{t('welcome.reopenHint')}</p>
            </div>
          ) : null}
        </div>

        <DialogFooter className="flex-row items-center justify-between gap-2 border-t px-6 py-4 sm:justify-between">
          <div className="flex items-center gap-1.5" aria-hidden>
            {WELCOME_SLIDES.map((s, i) => (
              <span
                key={s.id}
                className={cn(
                  'h-1.5 rounded-full transition-all',
                  i === index ? 'w-5 bg-primary' : 'w-1.5 bg-muted-foreground/30',
                )}
              />
            ))}
          </div>
          <div className="flex items-center gap-2">
            {isFirst ? (
              <Button type="button" variant="ghost" size="sm" onClick={() => completeWelcome(null)}>
                {t('welcome.skip')}
              </Button>
            ) : (
              <Button type="button" variant="ghost" size="sm" onClick={() => setIndex((i) => i - 1)}>
                <ArrowLeft className="size-4" aria-hidden />
                {t('welcome.back')}
              </Button>
            )}
            {isGoal ? (
              <Button type="button" variant="outline" size="sm" onClick={() => completeWelcome(null)}>
                {t('welcome.finish')}
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                onClick={() => setIndex((i) => i + 1)}
                data-testid="onboarding-welcome-next"
              >
                {isFirst ? t('welcome.start') : t('welcome.next')}
                <ArrowRight className="size-4" aria-hidden />
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default OnboardingWelcomeDialog;
