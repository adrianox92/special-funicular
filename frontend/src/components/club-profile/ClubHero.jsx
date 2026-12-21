import React from 'react';
import { useTranslation } from 'react-i18next';
import { CalendarDays, Flag, Globe, MapPin, Share2, Trophy, Users } from 'lucide-react';
import { toast } from 'sonner';
import { Avatar, AvatarFallback, AvatarImage } from '../ui/avatar';
import { Button } from '../ui/button';
import ClubJoinAction from './ClubJoinAction';

function clubInitials(name) {
  const words = String(name || '?').trim().split(/\s+/).filter(Boolean);
  return words
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
}

function websiteLabel(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/** Cabecera de la ficha pública: logo, nombre, datos de contacto, acciones y cifras del club. */
export default function ClubHero({ club, stats, viewer, onChanged }) {
  const { t } = useTranslation('clubs');

  const handleShare = async () => {
    const url = window.location.href;
    if (navigator.share) {
      try {
        await navigator.share({ title: club.name, url });
      } catch (err) {
        if (err?.name !== 'AbortError') toast.error(t('publicProfile.shareError'));
      }
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      toast.success(t('publicProfile.linkCopied'));
    } catch {
      toast.error(t('publicProfile.shareError'));
    }
  };

  const items = [
    { key: 'members', icon: Users, value: stats?.members },
    { key: 'competitions', icon: Trophy, value: stats?.competitions_finished },
    { key: 'circuits', icon: Flag, value: stats?.circuits },
    { key: 'upcoming', icon: CalendarDays, value: stats?.upcoming_events },
  ].filter((s) => s.value != null);

  return (
    <section className="relative isolate overflow-hidden bg-gradient-to-br from-zinc-950 via-zinc-900 to-red-950 text-white">
      {/* Franjas diagonales decorativas (mismo lenguaje que la imagen «Para redes»). */}
      <div aria-hidden className="pointer-events-none absolute inset-y-0 right-[8%] -z-10 hidden w-64 sm:block">
        <div className="absolute -top-10 left-0 h-[140%] w-12 -skew-x-[24deg] bg-red-600/80" />
        <div className="absolute -top-10 left-20 h-[140%] w-5 -skew-x-[24deg] bg-red-600/50" />
        <div className="absolute -top-10 left-32 h-[140%] w-2 -skew-x-[24deg] bg-red-600/40" />
      </div>
      <div
        aria-hidden
        className="pointer-events-none absolute -bottom-24 left-1/3 -z-10 size-96 rounded-full bg-red-600/20 blur-3xl"
      />

      <div className="mx-auto w-full max-w-7xl px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
          <Avatar className="size-24 rounded-2xl bg-white shadow-xl ring-4 ring-white/10 sm:size-28">
            {club.logo_url ? (
              <AvatarImage src={club.logo_url} alt={t('detail.logoAlt')} className="object-contain p-2" />
            ) : null}
            <AvatarFallback className="rounded-2xl bg-white text-3xl font-black italic text-zinc-900">
              {clubInitials(club.name)}
            </AvatarFallback>
          </Avatar>

          <div className="min-w-0 flex-1 space-y-3">
            <h1 className="break-words text-3xl font-black italic tracking-tight sm:text-5xl">{club.name}</h1>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-zinc-300">
              {club.city ? (
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="size-4 shrink-0" />
                  {club.city}
                </span>
              ) : null}
              {club.website_url ? (
                <a
                  href={club.website_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 hover:text-white hover:underline"
                >
                  <Globe className="size-4 shrink-0" />
                  {websiteLabel(club.website_url)}
                </a>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap gap-2 sm:flex-col lg:flex-row">
            <ClubJoinAction club={club} viewer={viewer} onChanged={onChanged} />
            <Button
              size="lg"
              variant="outline"
              className="gap-2 border-white/25 bg-white/5 text-white hover:bg-white/15 hover:text-white"
              onClick={handleShare}
            >
              <Share2 className="size-4" />
              {t('publicProfile.share')}
            </Button>
          </div>
        </div>

        {items.length > 0 ? (
          <dl className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {items.map(({ key, icon: Icon, value }) => (
              <div key={key} className="rounded-xl border border-white/10 bg-white/5 px-4 py-3 backdrop-blur-sm">
                <dt className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-zinc-400">
                  <Icon className="size-3.5" />
                  {t(`publicProfile.stats.${key}`)}
                </dt>
                <dd className="mt-1 text-2xl font-black italic">{value}</dd>
              </div>
            ))}
          </dl>
        ) : null}
      </div>
    </section>
  );
}
