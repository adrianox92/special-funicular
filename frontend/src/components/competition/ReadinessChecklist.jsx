import React from 'react';
import { useTranslation } from 'react-i18next';
import { Check, ChevronRight, Circle, ListChecks } from 'lucide-react';
import { Badge } from '../ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import CompetitionStatusActions from './CompetitionStatusActions';

/**
 * Comprobaciones antes de empezar. `required` marca lo imprescindible para "Empezar carrera".
 * @returns {Array<{ key: string, ok: boolean, required: boolean, detail: string, target: { tab?: string, section?: string } }>}
 */
export function buildReadinessChecks(competition, t) {
  const participants = competition?.participants || [];
  const categories = competition?.categories || [];
  const slots = competition?.num_slots || 0;
  const circuit = competition?.circuit_name || competition?.circuits?.name || '';
  const pendingSignups = competition?.signups_count || 0;
  const checks = [
    {
      key: 'published',
      ok: competition?.status !== 'draft',
      required: true,
      detail: competition?.status === 'draft' ? t('readiness.published.todo') : t('readiness.published.done'),
      target: null,
    },
    {
      key: 'participants',
      ok: participants.length > 0,
      required: true,
      detail: t('readiness.participants.detail', { count: participants.length, slots }),
      target: { tab: 'participants' },
    },
    {
      key: 'categories',
      ok: categories.length > 0,
      required: false,
      detail: categories.length
        ? categories.map((c) => c.name).join(', ')
        : t('readiness.categories.todo'),
      target: { tab: 'categories' },
    },
    {
      key: 'circuit',
      ok: Boolean(circuit),
      required: false,
      detail: circuit || t('readiness.circuit.todo'),
      target: { section: 'settings' },
    },
    {
      key: 'grid',
      ok: Boolean(competition?.start_grid),
      required: false,
      detail: competition?.start_grid ? t('readiness.grid.done') : t('readiness.grid.todo'),
      target: { tab: 'grid' },
    },
  ];
  if (pendingSignups > 0) {
    checks.push({
      key: 'signups',
      ok: false,
      required: false,
      detail: t('readiness.signups.detail', { count: pendingSignups }),
      target: { tab: 'signups' },
    });
  }
  return checks;
}

/** Tarjeta "Lista para empezar" de la sección Preparación. */
export default function ReadinessChecklist({ competition, competitionId, onNavigate, onChanged }) {
  const { t } = useTranslation('competitions');
  const checks = buildReadinessChecks(competition, t);
  const done = checks.filter((c) => c.ok).length;
  const requiredOk = checks.filter((c) => c.required).every((c) => c.ok);
  const isPublished = competition?.status === 'published';

  const description = !isPublished
    ? t('readiness.descriptionDraft')
    : requiredOk
      ? t('readiness.descriptionReady')
      : t('readiness.descriptionMissing');

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-base flex items-center gap-2">
            <ListChecks className="size-4" />
            {t('readiness.title')}
          </CardTitle>
          <Badge variant="secondary">{done}/{checks.length}</Badge>
        </div>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-1">
        {checks.map((c) => {
          const clickable = !c.ok && c.target;
          const Row = clickable ? 'button' : 'div';
          return (
            <Row
              key={c.key}
              type={clickable ? 'button' : undefined}
              onClick={clickable ? () => onNavigate?.(c.target) : undefined}
              className={`flex w-full items-center gap-3 rounded-md px-1 py-2 text-left ${clickable ? 'hover:bg-accent' : ''}`}
            >
              {c.ok ? (
                <span className="grid size-5 shrink-0 place-items-center rounded-full bg-green-600 text-white">
                  <Check className="size-3.5" />
                </span>
              ) : (
                <Circle className="size-5 shrink-0 text-muted-foreground" />
              )}
              <span className="min-w-0 flex-1">
                <span className={`block text-sm ${c.ok ? '' : 'font-medium'}`}>
                  {t(`readiness.${c.key}.title`)}
                  {!c.required && !c.ok ? (
                    <span className="ml-1 text-xs font-normal text-muted-foreground">
                      · {t('readiness.optional')}
                    </span>
                  ) : null}
                </span>
                <span className="block truncate text-xs text-muted-foreground">{c.detail}</span>
              </span>
              {clickable ? <ChevronRight className="size-4 shrink-0 text-muted-foreground" /> : null}
            </Row>
          );
        })}
        <div className="pt-2">
          <CompetitionStatusActions
            competitionId={competitionId}
            status={competition?.status}
            actionKey={isPublished ? 'start' : 'publish'}
            disabled={isPublished && !requiredOk}
            onChanged={onChanged}
            size="default"
            className="w-full"
          />
        </div>
      </CardContent>
    </Card>
  );
}
