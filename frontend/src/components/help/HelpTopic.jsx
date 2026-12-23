import React, { useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight } from 'lucide-react';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '../ui/breadcrumb';
import { Button } from '../ui/button';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '../ui/select';
import { cn } from '../../lib/utils';
import { getHelpSectionIcon } from './helpIcons';
import HelpArticles from './HelpArticles';

export default function HelpTopic({ section, groups, articleId, onArticleChange, getHref }) {
  const { t } = useTranslation('help');
  const navigate = useNavigate();

  // Al llegar con una pregunta concreta en el enlace, llevarla a la vista.
  useEffect(() => {
    if (articleId) {
      document.getElementById(`help-${articleId}`)?.scrollIntoView?.({ block: 'nearest' });
    } else {
      window.scrollTo?.(0, 0);
    }
    // Solo al cambiar de tema: abrir y cerrar preguntas no debe mover la página.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section.id]);

  return (
    <div className="grid gap-6 lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-10">
      <div className="lg:hidden">
        <Select value={section.id} onValueChange={(id) => navigate(getHref(id))}>
          <SelectTrigger aria-label={t('page.topics')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {groups.map((group) => (
              <SelectGroup key={group.id}>
                <SelectLabel>{group.title}</SelectLabel>
                {group.sections.map((s) => (
                  <SelectItem key={s.id} value={s.id}>{s.title}</SelectItem>
                ))}
              </SelectGroup>
            ))}
          </SelectContent>
        </Select>
      </div>

      <nav aria-label={t('page.topics')} className="hidden space-y-5 lg:block">
        {groups.map((group) => (
          <div key={group.id} className="space-y-1">
            <p className="px-3 text-xs font-medium text-muted-foreground">{group.title}</p>
            <ul>
              {group.sections.map((s) => {
                const Icon = getHelpSectionIcon(s.id);
                const active = s.id === section.id;
                return (
                  <li key={s.id}>
                    <Link
                      to={getHref(s.id)}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'flex items-start gap-2 rounded-md px-3 py-1.5 text-sm transition-colors hover:bg-accent',
                        active ? 'bg-accent font-medium text-foreground' : 'text-muted-foreground',
                      )}
                    >
                      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
                      {s.title}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="min-w-0 space-y-5">
        <Breadcrumb className="hidden lg:block">
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink asChild>
                <Link to="/help">{t('page.title')}</Link>
              </BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage>{section.title}</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <h2 className="text-xl font-semibold tracking-tight">{section.title}</h2>
            <p className="text-sm text-muted-foreground">{section.description}</p>
          </div>
          <Button asChild size="sm" className="w-fit shrink-0">
            <Link to={section.linkTo}>
              {section.linkLabel}
              <ArrowRight className="size-4" aria-hidden />
            </Link>
          </Button>
        </div>
        <HelpArticles
          entries={section.articles.map((article) => ({ article, section }))}
          value={articleId || ''}
          onValueChange={onArticleChange}
        />
      </div>
    </div>
  );
}
