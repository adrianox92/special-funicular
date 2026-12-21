import React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ChevronRight, Trophy } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { cn } from '../../lib/utils';
import { toIntlLocale } from '../../i18n/localeUtils';

const MEDAL = [
  'bg-amber-400 text-amber-950',
  'bg-zinc-300 text-zinc-900',
  'bg-orange-400 text-orange-950',
];

function formatDate(value, locale) {
  if (!value) return null;
  const ymd = String(value).slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const d = ymd ? new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3])) : new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(toIntlLocale(locale), { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Últimas competiciones cerradas del club con su podio. */
export default function ClubRecentResultsCard({ results = [] }) {
  const { t, i18n } = useTranslation('clubs');
  if (results.length === 0) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <Trophy className="size-5 text-amber-500" />
          {t('publicProfile.recentResults')}
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3 md:grid-cols-3">
        {results.map((r) => {
          const date = formatDate(r.event_date || r.finished_at, i18n.language);
          return (
            <Link
              key={r.public_slug}
              to={`/competitions/status/${encodeURIComponent(r.public_slug)}`}
              className="group flex flex-col rounded-xl border bg-card p-4 transition-colors hover:border-red-600/50 hover:bg-muted/40"
            >
              <p className="line-clamp-2 font-semibold leading-tight">{r.name}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {[date, r.circuit_name, t('publicProfile.driversCount', { count: r.participants })]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              <ol className="mt-3 space-y-1.5">
                {(r.podium || []).map((p, i) => (
                  <li key={`${p.position}-${p.driver_name}`} className="flex items-center gap-2 text-sm">
                    <span
                      className={cn(
                        'flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-black',
                        MEDAL[i] || 'bg-muted',
                      )}
                    >
                      {p.position}
                    </span>
                    <span className={cn('min-w-0 truncate', i === 0 && 'font-semibold')}>{p.driver_name}</span>
                  </li>
                ))}
              </ol>
              <span className="mt-auto inline-flex items-center gap-1 pt-3 text-sm font-medium text-red-600 group-hover:underline">
                {t('publicProfile.fullStandings')}
                <ChevronRight className="size-4" />
              </span>
            </Link>
          );
        })}
      </CardContent>
    </Card>
  );
}
