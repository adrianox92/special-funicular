import React from 'react';
import { useTranslation } from 'react-i18next';
import { ExternalLink } from 'lucide-react';
import { cn } from '../lib/utils';
import { Button } from './ui/button';
import { Card, CardContent, CardHeader } from './ui/card';

const GRID_COLS = { 1: 'md:max-w-md', 2: 'md:grid-cols-2', 3: 'md:grid-cols-3' };

function safeUrl(raw) {
  const s = raw == null ? '' : String(raw).trim();
  return /^https?:\/\//i.test(s) ? s : null;
}

/** Ficha técnica única: datos agrupados, referencias alternativas y enlaces a la prueba real. */
export default function CatalogDatasheet({ item, groups, updatedLabel }) {
  const { t } = useTranslation('catalog');
  const aliases = Array.isArray(item.aliases) ? item.aliases : [];
  const raceLinks = [
    { key: 'results', href: safeUrl(item.real_race_results_url), label: t('detail.raceResults') },
    { key: 'photos', href: safeUrl(item.real_race_photos_url), label: t('detail.racePhotos') },
  ].filter((link) => link.href);

  return (
    <Card>
      <CardHeader className="pb-2">
        <h2 className="text-xl font-semibold leading-none tracking-tight">{t('detail.sheetTitle')}</h2>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className={cn('grid grid-cols-1 gap-x-10 gap-y-6', GRID_COLS[groups.length])}>
          {groups.map((group) => (
            <section key={group.key} aria-labelledby={`catalog-sheet-${group.key}`}>
              <h3 id={`catalog-sheet-${group.key}`} className="mb-1 text-sm font-semibold">
                {t(`detail.sheetGroups.${group.key}`)}
              </h3>
              <dl>
                {group.rows.map((row) => (
                  <div key={row.key} className="flex justify-between gap-4 border-b border-border py-2 text-sm">
                    <dt className="text-muted-foreground">{row.label}</dt>
                    <dd className={cn('min-w-0 break-words text-right font-medium', row.mono && 'font-mono')}>
                      {row.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>

        {aliases.length > 0 ? (
          <section aria-labelledby="catalog-sheet-aliases">
            <h3 id="catalog-sheet-aliases" className="mb-1 text-sm font-semibold">{t('detail.aliasesTitle')}</h3>
            <ul className="space-y-1 text-sm">
              {aliases.map((alias) => (
                <li key={alias.id || alias.alias_reference}>
                  <span className="font-mono font-medium">{alias.alias_reference}</span>
                  <span className="text-muted-foreground">
                    {[
                      t(`aliases.types.${alias.alias_type}`, { defaultValue: alias.alias_type }),
                      alias.market && `${t('detail.aliasMarket')}: ${alias.market}`,
                      alias.ean && `${t('detail.aliasEan')}: ${alias.ean}`,
                      alias.brand_label,
                    ]
                      .filter(Boolean)
                      .map((part) => ` · ${part}`)
                      .join('')}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {raceLinks.length > 0 ? (
          <section aria-labelledby="catalog-sheet-racing">
            <h3 id="catalog-sheet-racing" className="mb-2 text-sm font-semibold">{t('detail.realRacing')}</h3>
            <div className="flex flex-wrap gap-2">
              {raceLinks.map((link) => (
                <Button key={link.key} variant="outline" size="sm" asChild>
                  <a href={link.href} target="_blank" rel="noopener noreferrer">
                    <ExternalLink aria-hidden />
                    {link.label}
                  </a>
                </Button>
              ))}
            </div>
          </section>
        ) : null}

        {updatedLabel ? (
          <p className="text-xs text-muted-foreground">
            {t('detail.fieldUpdated')}: {updatedLabel}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
