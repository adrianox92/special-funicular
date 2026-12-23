import React, { useState } from 'react';
import { Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from './ui/button';
import { Command, CommandInput, CommandItem, CommandList } from './ui/command';
import { useSparePartSuggestions } from '../hooks/useSparePartSuggestions';
import { formatInventoryCategory } from '../utils/formatUtils';

function PartSummary({ part }) {
  const { t } = useTranslation('inventory');
  const details = [
    part.brand,
    part.reference,
    part.category && formatInventoryCategory(part.category),
    part.teeth && t('catalogSearch.teeth', { count: part.teeth }),
    part.rpm && t('catalogSearch.rpm', { value: part.rpm }),
    part.size,
  ].filter(Boolean);
  return (
    <span className="min-w-0 flex-1">
      <span className="line-clamp-2 font-medium">{part.name}</span>
      <span className="block break-words text-xs text-muted-foreground">{details.join(' · ')}</span>
    </span>
  );
}

/**
 * Buscador del catálogo de recambios para el alta de inventario. Al elegir una pieza,
 * la página rellena el formulario. Si no está, se sigue a mano.
 *
 * @param {{ selected: object|null, onSelect: (part: object) => void, onClear: () => void }} props
 */
export default function SparePartSearch({ selected, onSelect, onClear }) {
  const { t } = useTranslation('inventory');
  const [query, setQuery] = useState('');
  const { parts, status } = useSparePartSuggestions(query);

  if (selected) {
    return (
      <div className="flex items-center gap-3 rounded-lg border border-border bg-muted/30 p-3 text-sm">
        <Check className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        <div className="min-w-0 flex-1 space-y-1">
          <PartSummary part={selected} />
          {!selected.category && (
            <p className="text-xs text-muted-foreground">{t('catalogSearch.chooseCategory')}</p>
          )}
        </div>
        <Button type="button" variant="outline" size="sm" onClick={onClear}>
          {t('catalogSearch.change')}
        </Button>
      </div>
    );
  }

  let message = '';
  if (parts.length === 0) {
    if (status === 'loading') message = t('catalogSearch.searching');
    else if (status === 'ready') message = t('catalogSearch.empty');
    else if (status === 'error') message = t('catalogSearch.error');
  }

  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold text-foreground">{t('catalogSearch.label')}</p>
      <Command shouldFilter={false} label={t('catalogSearch.label')} className="h-auto border border-border">
        <CommandInput
          value={query}
          onValueChange={setQuery}
          placeholder={t('catalogSearch.placeholder')}
        />
        <CommandList className="max-h-64">
          {parts.map((part) => (
            <CommandItem key={part.id} value={part.id} onSelect={() => onSelect(part)}>
              <PartSummary part={part} />
            </CommandItem>
          ))}
        </CommandList>
      </Command>
      <p className="text-xs text-muted-foreground" role="status">
        {message || t('catalogSearch.hint')}
      </p>
    </div>
  );
}
