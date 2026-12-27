import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowDownUp, ChevronDown, ChevronUp, ListOrdered, Shuffle } from 'lucide-react';
import { Button } from '../../ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card';
import { Label } from '../../ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select';
import { Switch } from '../../ui/switch';
import { Tabs, TabsList, TabsTrigger } from '../../ui/tabs';
import { TimeInput } from '../../ui/TimeInput';
import { normalizeTimeOnBlur } from '../../../utils/timeInputUtils';
import {
  groupByCategory, msToTime, shuffle, sortByQualifying, sortWithinBlocks, timeToMs,
} from '../../../utils/startGrid';

const swap = (list, i, j) => {
  const out = [...list];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
};

function QualifyingInput({ participant, onSave }) {
  const { t } = useTranslation('competitions');
  const [value, setValue] = useState(msToTime(participant.qualifying_time_ms));
  const commit = () => {
    const ms = timeToMs(normalizeTimeOnBlur(value));
    if (ms !== (participant.qualifying_time_ms ?? null)) onSave(ms);
  };
  return (
    <TimeInput
      className="h-9 w-28 text-right tabular-nums"
      aria-label={t('grid.order.timeAria', { name: participant.driver_name })}
      value={value}
      onChange={setValue}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
    />
  );
}

function MoveButtons({ upLabel, downLabel, first, last, onMove }) {
  return (
    <span className="flex shrink-0">
      <Button type="button" size="icon" variant="ghost" className="size-9" aria-label={upLabel} disabled={first} onClick={() => onMove(-1)}>
        <ChevronUp className="size-4" />
      </Button>
      <Button type="button" size="icon" variant="ghost" className="size-9" aria-label={downLabel} disabled={last} onClick={() => onMove(1)}>
        <ChevronDown className="size-4" />
      </Button>
    </span>
  );
}

/** Orden de salida: manual, por clasificatoria o por sorteo, con o sin bloques por categoría. */
export default function StartOrderCard({ participants, grid, categoryName, editable, onChange }) {
  const { t } = useTranslation('competitions');
  const [picked, setPicked] = useState(null);

  const picking = editable && grid.order_mode === 'manual' && picked !== null;
  const qualifying = grid.order_mode === 'qualifying';
  const groups = grid.by_category ? groupByCategory(participants) : [{ categoryId: null, list: participants }];
  const hasCategories = new Set(participants.map((p) => p.category_id ?? null)).size > 1;

  const setGrid = (patch) => {
    const next = { ...grid, ...patch };
    onChange(sortWithinBlocks(participants, next.by_category, (list) => list), next);
  };
  const setGroups = (next) => onChange(next.flatMap((g) => g.list), grid);
  const reorder = (sortBlock) => onChange(sortWithinBlocks(participants, grid.by_category, sortBlock), grid);

  const movePilot = (groupIndex, index, delta) =>
    setGroups(groups.map((g, i) => (i === groupIndex ? { ...g, list: swap(g.list, index, index + delta) } : g)));

  const saveTime = (id, ms) =>
    onChange(participants.map((p) => (p.id === id ? { ...p, qualifying_time_ms: ms } : p)), grid);

  const togglePick = (id) => {
    const next = picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id];
    if (next.length < participants.length) setPicked(next);
    else applyPicked(next);
  };
  const applyPicked = (ids) => {
    const rank = (p) => (ids.includes(p.id) ? ids.indexOf(p.id) : ids.length);
    reorder((list) => [...list].sort((a, b) => rank(a) - rank(b)));
    setPicked(null);
  };

  let position = 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('grid.order.title')}</CardTitle>
        <CardDescription>{t('grid.order.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {editable && (
          <>
            <div className="space-y-2">
              <Label id="grid-order-mode">{t('grid.order.mode')}</Label>
              <Tabs
                value={grid.order_mode}
                onValueChange={(order_mode) => {
                  setPicked(null);
                  setGrid({ order_mode });
                }}
              >
                <TabsList aria-labelledby="grid-order-mode" className="grid w-full grid-cols-3">
                  <TabsTrigger value="manual">{t('grid.order.manual')}</TabsTrigger>
                  <TabsTrigger value="qualifying">{t('grid.order.qualifying')}</TabsTrigger>
                  <TabsTrigger value="draw">{t('grid.order.draw')}</TabsTrigger>
                </TabsList>
              </Tabs>
            </div>
            {hasCategories && (
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <Label htmlFor="grid-by-category">{t('grid.order.byCategory')}</Label>
                  <p className="text-xs text-muted-foreground">{t('grid.order.byCategoryHint')}</p>
                </div>
                <Switch
                  id="grid-by-category"
                  checked={grid.by_category}
                  onCheckedChange={(by_category) => setGrid({ by_category })}
                />
              </div>
            )}
            {qualifying && (
              <div className="space-y-2">
                <Label htmlFor="grid-qualifying-order">{t('grid.order.whoFirst')}</Label>
                <Select value={grid.qualifying_order} onValueChange={(qualifying_order) => setGrid({ qualifying_order })}>
                  <SelectTrigger id="grid-qualifying-order"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="fastest">{t('grid.order.fastest')}</SelectItem>
                    <SelectItem value="slowest">{t('grid.order.slowest')}</SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">{t('grid.order.qualifyingHint')}</p>
              </div>
            )}
            {grid.order_mode === 'manual' && !picking && (
              <Button type="button" variant="outline" className="w-full" onClick={() => setPicked([])}>
                <ListOrdered className="size-4" />
                {t('grid.order.pick')}
              </Button>
            )}
            {picking && (
              <div className="space-y-2 rounded-md border bg-muted p-3">
                <p className="text-sm">{t('grid.order.pickHint')}</p>
                <div className="flex gap-2">
                  <Button type="button" size="sm" disabled={!picked.length} onClick={() => applyPicked(picked)}>
                    {t('grid.order.pickDone')}
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => setPicked(null)}>
                    {t('grid.order.pickCancel')}
                  </Button>
                </div>
              </div>
            )}
            {grid.order_mode === 'draw' && (
              <Button type="button" className="w-full" onClick={() => reorder((list) => shuffle(list))}>
                <Shuffle className="size-4" />
                {t('grid.order.drawButton')}
              </Button>
            )}
          </>
        )}

        {groups.map((group, gi) => (
          <div key={group.categoryId ?? 'all'} className="rounded-md border">
            {grid.by_category && (
              <div className="flex min-h-10 items-center justify-between gap-2 border-b bg-muted px-3 py-0.5">
                <span className="min-w-0 truncate text-sm font-medium">
                  {gi + 1}. {categoryName(group.categoryId)}
                  <span className="font-normal text-muted-foreground"> · {t('grid.pilots', { count: group.list.length })}</span>
                </span>
                {editable && !picking && groups.length > 1 && (
                  <MoveButtons
                    upLabel={t('grid.order.moveUp', { name: categoryName(group.categoryId) })}
                    downLabel={t('grid.order.moveDown', { name: categoryName(group.categoryId) })}
                    first={gi === 0}
                    last={gi === groups.length - 1}
                    onMove={(delta) => setGroups(swap(groups, gi, gi + delta))}
                  />
                )}
              </div>
            )}
            <ol className="divide-y">
              {group.list.map((p, i) => {
                position += 1;
                if (picking) {
                  const pickIndex = picked.filter((id) => !grid.by_category || group.list.some((x) => x.id === id)).indexOf(p.id);
                  return (
                    <li key={p.id}>
                      <button
                        type="button"
                        aria-pressed={pickIndex >= 0}
                        onClick={() => togglePick(p.id)}
                        className="flex min-h-12 w-full items-center gap-3 px-3 text-left hover:bg-accent"
                      >
                        <span className={`grid size-7 shrink-0 place-items-center rounded-full border text-sm font-semibold tabular-nums ${pickIndex >= 0 ? 'border-primary bg-primary text-primary-foreground' : 'border-dashed'}`}>
                          {pickIndex >= 0 ? pickIndex + 1 : ''}
                        </span>
                        <span className="min-w-0 truncate text-sm">{p.driver_name}</span>
                      </button>
                    </li>
                  );
                }
                return (
                  <li key={p.id} className="flex min-h-12 items-center gap-3 px-3 py-1">
                    <span className="w-6 shrink-0 text-center font-semibold tabular-nums">{position}</span>
                    <span className="min-w-0 flex-1 truncate text-sm">{p.driver_name}</span>
                    {editable && qualifying && <QualifyingInput participant={p} onSave={(ms) => saveTime(p.id, ms)} />}
                    {!editable && qualifying && (
                      <span className="text-sm tabular-nums text-muted-foreground">
                        {msToTime(p.qualifying_time_ms) || t('grid.order.noTime')}
                      </span>
                    )}
                    {editable && grid.order_mode === 'manual' && (
                      <MoveButtons
                        upLabel={t('grid.order.moveUp', { name: p.driver_name })}
                        downLabel={t('grid.order.moveDown', { name: p.driver_name })}
                        first={i === 0}
                        last={i === group.list.length - 1}
                        onMove={(delta) => movePilot(gi, i, delta)}
                      />
                    )}
                  </li>
                );
              })}
            </ol>
          </div>
        ))}

        {editable && qualifying && (
          <Button
            type="button"
            className="w-full"
            disabled={!participants.some((p) => p.qualifying_time_ms)}
            onClick={() => reorder((list) => sortByQualifying(list, grid.qualifying_order))}
          >
            <ArrowDownUp className="size-4" />
            {t('grid.order.applyQualifying')}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
