import React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Check, ChevronRight, PlayCircle } from 'lucide-react';
import { useOnboardingStatus } from '../../context/OnboardingContext';
import { Button } from '../ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { cn } from '../../lib/utils';
import { getHelpSectionIcon } from './helpIcons';

function FirstSteps({ guide }) {
  const { t } = useTranslation('help');
  const { steps: status, openWelcome } = useOnboardingStatus();
  const isDone = (id) => Boolean(status.find((s) => s.id === id)?.done);

  return (
    <Card>
      <CardHeader className="gap-3 space-y-0 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1.5">
          <CardTitle className="text-lg">{guide.title}</CardTitle>
          <CardDescription>{guide.intro}</CardDescription>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="w-fit shrink-0"
          onClick={openWelcome}
          data-testid="help-open-welcome"
        >
          <PlayCircle className="size-4" aria-hidden />
          {t('onboarding:openWelcomeLong')}
        </Button>
      </CardHeader>
      <CardContent>
        <ol className="grid gap-x-6 gap-y-5 sm:grid-cols-2 lg:grid-cols-4">
          {guide.steps.map((step, i) => {
            const done = isDone(step.id);
            return (
              <li key={step.id} className="flex gap-3 lg:flex-col">
                <span
                  className={cn(
                    'flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold tabular-nums',
                    done ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground',
                  )}
                >
                  {done ? <Check className="size-4" aria-hidden /> : <span aria-hidden>{i + 1}</span>}
                  {done && <span className="sr-only">{t('page.stepDone')}</span>}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
                  <p className="font-medium">{step.title}</p>
                  <p className="leading-relaxed text-muted-foreground">{step.body}</p>
                  <Link to={step.linkTo} className="mt-auto w-fit pt-1 font-medium text-primary underline underline-offset-4">
                    {step.linkLabel}
                  </Link>
                </div>
              </li>
            );
          })}
        </ol>
      </CardContent>
    </Card>
  );
}

export default function HelpHome({ firstSteps, popular, groups, getHref }) {
  const { t } = useTranslation('help');
  return (
    <div className="space-y-10">
      <section aria-labelledby="help-popular" className="space-y-3">
        <h2 id="help-popular" className="text-sm font-medium text-muted-foreground">{t('page.popular')}</h2>
        <div className="flex flex-wrap gap-2">
          {popular.map(({ article, section }) => (
            <Button
              key={article.id}
              asChild
              variant="secondary"
              size="sm"
              className="h-auto min-h-8 whitespace-normal py-1.5 text-left font-normal"
            >
              <Link to={getHref(section.id, article.id)}>{article.question}</Link>
            </Button>
          ))}
        </div>
      </section>

      <section id="primeros-pasos" className="scroll-mt-24">
        <FirstSteps guide={firstSteps} />
      </section>

      {groups.map((group) => (
        <section key={group.id} aria-labelledby={`help-group-${group.id}`} className="space-y-4">
          <div>
            <h2 id={`help-group-${group.id}`} className="text-lg font-semibold tracking-tight">{group.title}</h2>
            <p className="text-sm text-muted-foreground">{group.description}</p>
          </div>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {group.sections.map((section) => {
              const Icon = getHelpSectionIcon(section.id);
              return (
                <li key={section.id}>
                  <Link
                    to={getHref(section.id)}
                    className="group block h-full rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Card className="flex h-full items-start gap-3 p-4 transition-colors group-hover:bg-accent">
                      <Icon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
                      <div className="min-w-0 flex-1 space-y-1">
                        <h3 className="text-sm font-semibold leading-snug">{section.title}</h3>
                        <p className="text-sm leading-snug text-muted-foreground">{section.description}</p>
                      </div>
                      <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                    </Card>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
