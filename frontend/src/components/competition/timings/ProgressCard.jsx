import React from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '../../ui/badge';
import { Card, CardContent } from '../../ui/card';

export default function ProgressCard({ progress }) {
  const { t } = useTranslation('competitions');
  if (!progress) return null;
  const items = [
    { label: t('timingsPage.progress.participants'), value: progress.participants_count },
    { label: t('timingsPage.progress.rounds'), value: progress.rounds },
    {
      label: t('timingsPage.progress.timings'),
      value: `${progress.times_registered} / ${progress.total_required_times}`,
    },
  ];
  return (
    <Card>
      <CardContent className="pt-6">
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-semibold">{t('timingsPage.progress.title')}</h3>
          <Badge
            className={
              progress.is_completed ? 'bg-green-600 hover:bg-green-600' : 'bg-amber-500 hover:bg-amber-500'
            }
          >
            {progress.is_completed ? t('timingsPage.progress.completed') : t('timingsPage.progress.inProgress')}
          </Badge>
        </div>
        <div className="flex items-center gap-3 mb-4">
          <div className="flex-1 h-2.5 rounded-full bg-muted overflow-hidden">
            <div
              className="h-full rounded-full bg-primary transition-all"
              style={{ width: `${progress.progress_percentage}%` }}
            />
          </div>
          <span className="text-muted-foreground text-sm tabular-nums">{progress.progress_percentage}%</span>
        </div>
        <div className="grid grid-cols-3 gap-4">
          {items.map((it) => (
            <div key={it.label} className="text-center">
              <small className="text-muted-foreground block">{it.label}</small>
              <span className="font-semibold tabular-nums">{it.value}</span>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
