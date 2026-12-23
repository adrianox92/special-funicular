import React, { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Search, X } from 'lucide-react';
import HelpAssistant from '../components/HelpAssistant';
import HelpArticles from '../components/help/HelpArticles';
import HelpHome from '../components/help/HelpHome';
import HelpTopic from '../components/help/HelpTopic';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { useAuth } from '../context/AuthContext';
import { isLicenseAdminUser } from '../lib/licenseAdmin';
import {
  getHelpGroups,
  getPopularArticles,
  getPrimerosPasos,
  resolveHelpSectionId,
  visibleHelpSections,
} from '../content/helpGuide';
import { searchHelp } from '../utils/helpSearch';

const getHref = (sectionId, articleId) =>
  `/help?tema=${sectionId}${articleId ? `&pregunta=${articleId}` : ''}`;

const HelpPage = () => {
  const { user } = useAuth();
  const { t, i18n } = useTranslation('help');
  const locale = i18n.language;
  const isAdmin = isLicenseAdminUser(user);
  const navigate = useNavigate();
  const { hash } = useLocation();
  const [searchParams] = useSearchParams();
  const [query, setQuery] = useState('');
  const [openResult, setOpenResult] = useState('');

  const sections = useMemo(() => visibleHelpSections(isAdmin, locale), [isAdmin, locale]);
  const groups = useMemo(() => getHelpGroups(isAdmin, locale), [isAdmin, locale]);
  const popular = useMemo(() => getPopularArticles(sections, locale), [sections, locale]);
  const results = useMemo(() => searchHelp(sections, query), [sections, query]);

  const topicId = resolveHelpSectionId(searchParams.get('tema'));
  const section = sections.find((s) => s.id === topicId);
  const isSearching = query.trim().length > 1;

  // Enlaces de la ayuda anterior: /help#tiempos → /help?tema=tiempos
  useEffect(() => {
    const legacyId = resolveHelpSectionId(hash.slice(1));
    if (sections.some((s) => s.id === legacyId)) navigate(getHref(legacyId), { replace: true });
  }, [hash, sections, navigate]);

  const handleQueryChange = (value) => {
    setQuery(value);
    setOpenResult('');
  };

  return (
    <div className="space-y-8">
      <div className="space-y-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight">{t('page.title')}</h1>
          <p className="text-sm text-muted-foreground">{t('page.lead')}</p>
        </div>
        <div className="relative max-w-2xl" role="search">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            value={query}
            onChange={(e) => handleQueryChange(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && handleQueryChange('')}
            placeholder={t('search.placeholder')}
            aria-label={t('search.label')}
            className="h-11 px-10"
          />
          {query && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="absolute right-1 top-1/2 size-9 -translate-y-1/2"
              onClick={() => handleQueryChange('')}
              aria-label={t('search.clear')}
            >
              <X className="size-4" aria-hidden />
            </Button>
          )}
        </div>
      </div>

      {isSearching ? (
        <section className="max-w-3xl space-y-4" aria-label={t('search.results')}>
          <p className="text-sm text-muted-foreground" role="status">
            {results.length > 0
              ? t('search.count', { count: results.length })
              : t('search.empty', { query: query.trim() })}
          </p>
          {results.length > 0 && (
            <HelpArticles
              entries={results}
              value={openResult}
              onValueChange={setOpenResult}
              showSection
            />
          )}
        </section>
      ) : section ? (
        <HelpTopic
          section={section}
          groups={groups}
          articleId={searchParams.get('pregunta')}
          onArticleChange={(id) => navigate(getHref(section.id, id), { replace: true, preventScrollReset: true })}
          getHref={getHref}
        />
      ) : (
        <HelpHome firstSteps={getPrimerosPasos(locale)} popular={popular} groups={groups} getHref={getHref} />
      )}

      <HelpAssistant suggestedQuestion={isSearching ? query.trim() : ''} />

      <p className="text-sm text-muted-foreground">
        {t('page.contact')}{' '}
        <Link to="/contacto" className="font-medium text-primary hover:underline">{t('page.contactLink')}</Link>
      </p>
    </div>
  );
};

export default HelpPage;
