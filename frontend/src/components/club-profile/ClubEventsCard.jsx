import React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { CalendarDays, Clock, MapPin } from 'lucide-react';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { cn } from '../../lib/utils';
import { clubEventCategoryMeta } from '../../constants/clubEventCategories';
import { toIntlLocale } from '../../i18n/localeUtils';

function dateParts(ymd, locale) {
  const m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const intl = toIntlLocale(locale);
  return {
    day: d.getDate(),
    month: d.toLocaleDateString(intl, { month: 'short' }).replace('.', ''),
    weekday: d.toLocaleDateString(intl, { weekday: 'long' }),
  };
}

/** Próximos eventos con bloque de calendario y acceso directo a las competiciones. */
export default function ClubEventsCard({ events = [] }) {
  const { t, i18n } = useTranslation('clubs');
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <CalendarDays className="size-5 text-red-600" />
          {t('publicProfile.upcomingEvents')}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {events.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed py-8 text-center">
            <CalendarDays className="size-8 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">{t('publicProfile.noUpcoming')}</p>
          </div>
        ) : (
          <ul className="space-y-3">
            {events.map((ev) => {
              const cat = clubEventCategoryMeta(ev.event_category);
              const parts = dateParts(ev.event_date, i18n.language);
              const slug = ev.competitions?.public_slug;
              const time = ev.start_time ? String(ev.start_time).slice(0, 5) : null;
              return (
                <li key={ev.id} className="flex gap-4 rounded-xl border bg-card p-3 transition-colors hover:bg-muted/40">
                  <div className="flex w-16 shrink-0 flex-col items-center self-start overflow-hidden rounded-lg border bg-background text-center">
                    <span className="w-full bg-red-600 py-0.5 text-[11px] font-bold uppercase tracking-wide text-white">
                      {parts?.month || '—'}
                    </span>
                    <span className="py-1 text-2xl font-black leading-none">{parts?.day ?? '—'}</span>
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold leading-tight">{ev.title}</p>
                      <Badge variant="outline" className={cn('shrink-0 text-xs font-normal', cat.badgeClass)}>
                        {cat.label}
                      </Badge>
                    </div>
                    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                      {parts ? <span className="capitalize">{parts.weekday}</span> : null}
                      {time ? (
                        <span className="inline-flex items-center gap-1">
                          <Clock className="size-3.5" />
                          {time}
                        </span>
                      ) : null}
                      {ev.location ? (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="size-3.5" />
                          {ev.location}
                        </span>
                      ) : null}
                    </p>
                    {ev.description ? <p className="line-clamp-2 text-sm text-muted-foreground">{ev.description}</p> : null}
                    {slug ? (
                      <Button size="sm" variant="link" className="h-auto p-0 sm:hidden" asChild>
                        <Link to={`/competitions/signup/${encodeURIComponent(slug)}`}>{t('publicProfile.viewCompetition')} →</Link>
                      </Button>
                    ) : null}
                  </div>
                  {slug ? (
                    <div className="hidden shrink-0 items-center sm:flex">
                      <Button size="sm" asChild>
                        <Link to={`/competitions/signup/${encodeURIComponent(slug)}`}>{t('publicProfile.viewCompetition')}</Link>
                      </Button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
