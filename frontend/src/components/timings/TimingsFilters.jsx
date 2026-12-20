import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, ChevronsUpDown, Filter, Search, X } from 'lucide-react';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { Label } from '../ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '../ui/command';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '../ui/sheet';
import { cn } from '../../lib/utils';

export const PERIOD_OPTIONS = ['all', '7', '30', '90', '365'];
const ALL = '__all__';

const vehicleLabel = (v) => `${v.manufacturer ?? ''} ${v.model ?? ''}`.trim() || String(v.id);

function VehicleCombobox({ vehicles, value, onChange, className, testId }) {
  const { t } = useTranslation('timings');
  const [open, setOpen] = useState(false);
  const selected = vehicles.find((v) => String(v.id) === String(value));
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          data-testid={testId}
          className={cn('h-9 justify-between font-normal', !selected && 'text-muted-foreground', className)}
        >
          <span className="flex min-w-0 items-center gap-2">
            <Search className="size-4 shrink-0 opacity-60" aria-hidden />
            <span className="truncate">{selected ? vehicleLabel(selected) : t('list.searchVehicle')}</span>
          </span>
          <ChevronsUpDown className="ml-2 size-4 shrink-0 opacity-50" aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[--radix-popover-trigger-width] min-w-64 p-0" align="start">
        <Command>
          <CommandInput placeholder={t('searchVehiclePlaceholder')} />
          <CommandList>
            <CommandEmpty>{t('noMatches')}</CommandEmpty>
            <CommandGroup>
              <CommandItem
                value={`__all ${t('allVehicles')}`}
                onSelect={() => {
                  onChange('');
                  setOpen(false);
                }}
              >
                <Check className={cn('mr-2 size-4', value ? 'opacity-0' : 'opacity-100')} />
                {t('allVehicles')}
              </CommandItem>
              {vehicles.map((v) => (
                <CommandItem
                  key={v.id}
                  value={`${vehicleLabel(v)} ${v.id}`}
                  onSelect={() => {
                    onChange(String(v.id));
                    setOpen(false);
                  }}
                >
                  <Check className={cn('mr-2 size-4', String(v.id) === String(value) ? 'opacity-100' : 'opacity-0')} />
                  {vehicleLabel(v)}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

function CircuitSelect({ circuits, value, onChange, className, testId }) {
  const { t } = useTranslation('timings');
  return (
    <Select value={value || ALL} onValueChange={(v) => onChange(v === ALL ? '' : v)}>
      <SelectTrigger className={cn('h-9', className)} data-testid={testId}>
        <SelectValue placeholder={t('allCircuits')} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>{t('allCircuits')}</SelectItem>
        {circuits.map((c) => (
          <SelectItem key={c.id} value={c.id}>
            {c.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function PeriodSelect({ value, onChange, className }) {
  const { t } = useTranslation('timings');
  return (
    <Select value={value || 'all'} onValueChange={onChange}>
      <SelectTrigger className={cn('h-9', className)}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {PERIOD_OPTIONS.map((p) => (
          <SelectItem key={p} value={p}>
            {t(`list.period.${p}`)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * Filtros comunes a «Por circuito» y «Sesiones recientes».
 * filter = { vehicle, circuit_id, period }.
 */
export default function TimingsFilters({ vehicles, circuits, filter, onChange, onClear }) {
  const { t } = useTranslation('timings');
  const { t: tCommon } = useTranslation('common');
  const [sheetOpen, setSheetOpen] = useState(false);
  const set = (patch) => onChange({ ...filter, ...patch });
  const active = Boolean(filter.vehicle || filter.circuit_id || (filter.period && filter.period !== 'all'));
  const sheetActiveCount = (filter.vehicle ? 1 : 0) + (filter.period && filter.period !== 'all' ? 1 : 0);

  return (
    <>
      <div className="hidden flex-wrap items-center gap-2 md:flex">
        <VehicleCombobox
          vehicles={vehicles}
          value={filter.vehicle}
          onChange={(vehicle) => set({ vehicle })}
          className="w-64"
          testId="timings-filter-vehicle"
        />
        <CircuitSelect
          circuits={circuits}
          value={filter.circuit_id}
          onChange={(circuit_id) => set({ circuit_id })}
          className="w-56"
          testId="timings-filter-circuit"
        />
        <PeriodSelect value={filter.period} onChange={(period) => set({ period })} className="w-44" />
        {active && (
          <Button type="button" variant="ghost" size="sm" className="text-muted-foreground" onClick={onClear}>
            <X className="mr-1 size-4" />
            {t('list.clear')}
          </Button>
        )}
      </div>

      <div className="flex gap-2 md:hidden">
        <CircuitSelect
          circuits={circuits}
          value={filter.circuit_id}
          onChange={(circuit_id) => set({ circuit_id })}
          className="min-w-0 flex-1"
        />
        <Button type="button" variant="outline" className="h-9 shrink-0" onClick={() => setSheetOpen(true)}>
          <Filter className="mr-1 size-4" />
          {t('list.filtersButton')}
          {sheetActiveCount > 0 && (
            <Badge variant="secondary" className="ml-1.5 px-1.5">
              {sheetActiveCount}
            </Badge>
          )}
        </Button>
      </div>

      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent side="bottom" className="rounded-t-xl">
          <SheetHeader className="text-left">
            <SheetTitle>{t('list.filtersTitle')}</SheetTitle>
          </SheetHeader>
          <div className="mt-4 space-y-4">
            <div className="space-y-2">
              <Label>{t('vehicle')}</Label>
              <VehicleCombobox
                vehicles={vehicles}
                value={filter.vehicle}
                onChange={(vehicle) => set({ vehicle })}
                className="w-full"
              />
            </div>
            <div className="space-y-2">
              <Label>{t('list.col.date')}</Label>
              <PeriodSelect value={filter.period} onChange={(period) => set({ period })} className="w-full" />
            </div>
            <div className="flex gap-2 pt-2">
              <Button type="button" variant="outline" className="flex-1" onClick={onClear} disabled={!active}>
                {t('list.clear')}
              </Button>
              <Button type="button" className="flex-1" onClick={() => setSheetOpen(false)}>
                {tCommon('actions.close')}
              </Button>
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
