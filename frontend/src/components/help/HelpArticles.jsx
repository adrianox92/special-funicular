import React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight, ExternalLink, Info } from 'lucide-react';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '../ui/accordion';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';

function ArticleBody({ article }) {
  const { t } = useTranslation('help');
  return (
    <div className="max-w-2xl space-y-4">
      <ol className="space-y-2.5">
        {article.steps.map((step, i) => (
          <li key={step} className="flex gap-3 leading-relaxed">
            {article.steps.length > 1 && (
              <span
                aria-hidden
                className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium tabular-nums text-muted-foreground"
              >
                {i + 1}
              </span>
            )}
            <span className="min-w-0 [overflow-wrap:anywhere]">{step}</span>
          </li>
        ))}
      </ol>
      {article.notes?.length > 0 && (
        <div className="flex gap-3 rounded-md bg-muted px-3 py-2.5 text-muted-foreground">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
          <div className="space-y-1.5 leading-relaxed" aria-label={t('page.notes')} role="note">
            {article.notes.map((note) => (
              <p key={note}>{note}</p>
            ))}
          </div>
        </div>
      )}
      {article.linkTo && (
        <Button asChild variant="outline" size="sm">
          {article.linkTo.startsWith('https://') ? (
            <a href={article.linkTo} target="_blank" rel="noopener noreferrer">
              {article.linkLabel}
              <ExternalLink className="size-4" aria-hidden />
            </a>
          ) : (
            <Link to={article.linkTo}>
              {article.linkLabel}
              <ArrowRight className="size-4" aria-hidden />
            </Link>
          )}
        </Button>
      )}
    </div>
  );
}

/**
 * Lista de preguntas desplegables. `entries` son pares { article, section };
 * con `showSection` se indica de qué tema viene cada una.
 */
export default function HelpArticles({ entries, value, onValueChange, showSection = false }) {
  return (
    <Accordion
      type="single"
      collapsible
      value={value}
      onValueChange={onValueChange}
      className="rounded-lg border bg-card px-4 text-card-foreground"
    >
      {entries.map(({ article, section }) => (
        <AccordionItem key={article.id} value={article.id} id={`help-${article.id}`} className="scroll-mt-24">
          <AccordionTrigger>
            <span className="flex min-w-0 flex-1 flex-col items-start gap-1.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
              <span>{article.question}</span>
              {showSection && <Badge variant="secondary" className="shrink-0">{section.title}</Badge>}
            </span>
          </AccordionTrigger>
          <AccordionContent>
            <ArticleBody article={article} />
          </AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  );
}
