import React from 'react';
import { useTranslation } from 'react-i18next';
import { Info, Settings, Shuffle } from 'lucide-react';
import { Alert, AlertDescription } from '../../ui/alert';
import { Badge } from '../../ui/badge';
import { Button } from '../../ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card';
import { Label } from '../../ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select';
import { Switch } from '../../ui/switch';
import { Tabs, TabsList, TabsTrigger } from '../../ui/tabs';
import { buildHeats, competitionLanes, shuffle } from '../../../utils/startGrid';
import LaneLabel from './LaneLabel';

/** Mangas que salen del orden de salida y carril de cada piloto en la ronda 1. */
export default function HeatsCard({ competition, participants, grid, categoryName, editable, onChange, onOpenSettings }) {
  const { t } = useTranslation('competitions');
  const simultaneous = competition?.heat_mode === 'SIMULTANEOUS';
  const lanes = competitionLanes(competition);

  if (!simultaneous || !lanes) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('grid.heats.title')}</CardTitle>
          <CardDescription>{simultaneous ? t('grid.heats.noLanes') : t('grid.heats.notSimultaneous')}</CardDescription>
        </CardHeader>
        {editable && (
          <CardContent>
            <Button type="button" variant="outline" onClick={onOpenSettings}>
              <Settings className="size-4" />
              {t('grid.heats.openSettings')}
            </Button>
          </CardContent>
        )}
      </Card>
    );
  }

  const byId = new Map(participants.map((p) => [p.id, p]));
  const heats = buildHeats(participants, lanes, grid);

  const saveLanes = (lanesById) =>
    onChange(participants.map((p) => (lanesById.has(p.id) ? { ...p, start_lane: lanesById.get(p.id) } : p)), grid);

  /** Si el carril ya tiene piloto en esa manga, los dos se intercambian. */
  const chooseLane = (heat, id, lane) => {
    const previous = heat.find((s) => s.id === id).lane;
    saveLanes(new Map(heat.map((s) => [s.id, s.id === id ? lane : s.lane === lane ? previous : s.lane])));
  };

  const drawLanes = () =>
    saveLanes(
      new Map(
        heats.flatMap((heat) => {
          const drawn = shuffle(Array.from({ length: lanes }, (_, i) => i + 1));
          return heat.map((s, i) => [s.id, drawn[i]]);
        }),
      ),
    );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('grid.heats.title')}</CardTitle>
        <CardDescription>{t('grid.heats.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {editable && (
          <>
            <div className="space-y-2">
              <Label id="grid-lane-mode">{t('grid.heats.laneMode')}</Label>
              <Tabs value={grid.lane_mode} onValueChange={(lane_mode) => onChange(participants, { ...grid, lane_mode })}>
                <TabsList aria-labelledby="grid-lane-mode" className="grid w-full grid-cols-3">
                  <TabsTrigger value="order">{t('grid.heats.byOrder')}</TabsTrigger>
                  <TabsTrigger value="draw">{t('grid.order.draw')}</TabsTrigger>
                  <TabsTrigger value="manual">{t('grid.order.manual')}</TabsTrigger>
                </TabsList>
              </Tabs>
            </div>
            {grid.lane_mode === 'draw' && (
              <Button type="button" className="w-full" onClick={drawLanes}>
                <Shuffle className="size-4" />
                {t('grid.heats.drawButton')}
              </Button>
            )}
            {grid.by_category && (
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <Label htmlFor="grid-mix">{t('grid.heats.mix')}</Label>
                  <p className="text-xs text-muted-foreground">{t('grid.heats.mixHint')}</p>
                </div>
                <Switch
                  id="grid-mix"
                  checked={grid.mix_categories}
                  onCheckedChange={(mix_categories) => onChange(participants, { ...grid, mix_categories })}
                />
              </div>
            )}
          </>
        )}
        {competition.lane_rotation && (
          <Alert>
            <Info className="size-4" />
            <AlertDescription>{t('grid.heats.rotationHint')}</AlertDescription>
          </Alert>
        )}
        {heats.map((heat, i) => {
          const categories = [...new Set(heat.map((s) => byId.get(s.id).category_id ?? null))];
          return (
            <div key={heat[0].id} className="rounded-md border">
              <div className="flex min-h-10 items-center justify-between gap-2 border-b bg-muted px-3">
                <span className="text-sm font-medium">{t('grid.heat', { n: i + 1 })}</span>
                <span className="flex flex-wrap justify-end gap-1">
                  {categories.map((c) => (
                    <Badge key={c ?? 'none'} variant="outline">{categoryName(c)}</Badge>
                  ))}
                </span>
              </div>
              <ul className="divide-y">
                {[...heat].sort((a, b) => a.lane - b.lane).map((slot) => {
                  const name = byId.get(slot.id).driver_name;
                  return (
                    <li key={slot.id} className="flex min-h-12 items-center justify-between gap-3 px-3 py-1">
                      <span className="min-w-0 truncate text-sm">{name}</span>
                      {editable && grid.lane_mode === 'manual' ? (
                        <Select value={String(slot.lane)} onValueChange={(v) => chooseLane(heat, slot.id, Number(v))}>
                          <SelectTrigger className="h-9 w-32 shrink-0" aria-label={t('grid.heats.laneAria', { name })}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {Array.from({ length: lanes }, (_, k) => (
                              <SelectItem key={k + 1} value={String(k + 1)}><LaneLabel lane={k + 1} /></SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      ) : (
                        <LaneLabel lane={slot.lane} />
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
