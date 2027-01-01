import React from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from './ui/button';
import { Spinner } from './ui/spinner';
import CatalogListingImage from './CatalogListingImage';

function ResultRow({ item, selected, onSelect, t }) {
  const details = [item.manufacturer, item.vehicle_type, item.commercial_release_year].filter(Boolean);
  return (
    <li>
      <button
        type="button"
        aria-pressed={selected}
        className={`flex w-full items-center gap-3 p-3 text-left text-sm hover:bg-muted ${selected ? 'bg-muted' : ''}`}
        onClick={() => onSelect(item)}
      >
        <span className="flex h-14 w-20 shrink-0 items-center justify-center overflow-hidden rounded bg-muted">
          {item.image_url ? (
            <CatalogListingImage
              imageUrl={item.image_url}
              alt=""
              className="h-14 w-20 object-contain"
              sizes="80px"
            />
          ) : (
            <span className="px-1 text-center text-xs text-muted-foreground">{t('catalogSuggest.noImage')}</span>
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block break-words font-medium">{item.model_name}</span>
          <span className="block break-words text-muted-foreground">{details.join(' · ')}</span>
          <span className="block break-all font-mono text-xs text-muted-foreground">{item.reference}</span>
        </span>
      </button>
    </li>
  );
}

/** Resultados de useCatalogSearch, con el total y la opción de seguir cargando. */
export default function CatalogSearchResults({ results, selectedId, onSelect }) {
  const { t } = useTranslation('vehicles');
  const { query, items, total, pageSize, partial, failed, loadingMore, loadMore } = results;

  if (items.length === 0) {
    if (failed) return <p className="text-sm text-destructive">{t('addPage.catalogSearchError')}</p>;
    if (!query) return null;
    return <p className="text-sm text-muted-foreground">{t('addPage.catalogNoResults')}</p>;
  }

  const remaining = total - items.length;
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {partial
          ? t('addPage.catalogPartial')
          : t('addPage.catalogResultCount', { count: total })}
      </p>
      <ul className="max-h-[28rem] divide-y overflow-auto rounded-md border">
        {items.map((item) => (
          <ResultRow key={item.id} item={item} selected={item.id === selectedId} onSelect={onSelect} t={t} />
        ))}
        {remaining > 0 && (
          <li className="p-3">
            <Button type="button" variant="outline" className="w-full" disabled={loadingMore} onClick={loadMore}>
              {loadingMore && <Spinner className="mr-2 size-4" />}
              {t('addPage.catalogLoadMore', { count: Math.min(pageSize, remaining), shown: items.length, total })}
            </Button>
          </li>
        )}
      </ul>
      {failed && <p className="text-sm text-destructive">{t('addPage.catalogSearchError')}</p>}
    </div>
  );
}
