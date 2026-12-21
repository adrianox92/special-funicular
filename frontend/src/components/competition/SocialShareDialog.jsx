import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, Share2 } from 'lucide-react';
import { toast } from 'sonner';
import axios from '../../lib/axios';
import { Button } from '../ui/button';
import { Alert, AlertDescription } from '../ui/alert';
import { Skeleton } from '../ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import {
  SOCIAL_FORMATS,
  canvasToPngBlob,
  drawCompetitionSocialImage,
  loadSocialLogo,
} from '../../utils/competitionSocialImage';

function eventDateLabel(competition, locale) {
  const raw = competition?.event_date || competition?.created_at;
  if (!raw) return null;
  const ymd = String(raw).slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const date = ymd ? new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3])) : new Date(raw);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' });
}

function fileName(competitionName, format) {
  const safe = String(competitionName || 'competicion').replace(/[^a-zA-Z0-9]/g, '_');
  const date = new Date().toISOString().split('T')[0];
  return `competicion_${safe}_${format === 'story' ? 'historia' : 'publicacion'}_${date}.png`;
}

/**
 * Imagen «Para redes» de una competición finalizada, en formato historia (9:16) o publicación (4:5).
 *
 * @param {object} props
 * @param {boolean} props.open
 * @param {(open: boolean) => void} props.onOpenChange
 * @param {string} props.dataUrl — endpoint que devuelve los datos (…/export/social-data)
 */
export default function SocialShareDialog({ open, onOpenChange, dataUrl }) {
  const { t, i18n } = useTranslation('competitions');
  const [format, setFormat] = useState('story');
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const blobRef = useRef(null);
  const logoRef = useRef(null);
  const clubLogoRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    setError(null);
    Promise.all([axios.get(dataUrl), logoRef.current ? logoRef.current : loadSocialLogo()])
      .then(async ([res, logo]) => {
        // El logo del club llega como data URL: se dibuja en el canvas sin problemas de CORS.
        const clubLogo = res.data?.club_logo ? await loadSocialLogo(res.data.club_logo) : null;
        if (cancelled) return;
        logoRef.current = logo;
        clubLogoRef.current = clubLogo;
        setData(res.data);
      })
      .catch((err) => {
        if (cancelled) return;
        console.error('social-data:', err);
        setError(err.response?.data?.error || t('export.social.loadError'));
      });
    return () => {
      cancelled = true;
    };
  }, [open, dataUrl, t]);

  useEffect(() => {
    if (!open || !data) return undefined;
    let cancelled = false;
    const canvas = document.createElement('canvas');
    const rounds = data.competition.rounds;
    drawCompetitionSocialImage(canvas, data, {
      format,
      logo: logoRef.current,
      clubLogo: clubLogoRef.current,
      labels: {
        results: t('export.social.results'),
        fastestLap: t('export.social.fastestLap'),
        pointsShort: t('export.social.pointsShort'),
        tagline: t('export.social.tagline'),
        date: eventDateLabel(data.competition, i18n.language),
        roundsText: rounds ? t('export.social.rounds', { count: rounds }) : null,
        driversText: t('export.social.drivers', { count: data.participant_count }),
      },
    });
    canvasToPngBlob(canvas)
      .then((blob) => {
        if (cancelled) return;
        blobRef.current = blob;
        const url = URL.createObjectURL(blob);
        // La vista previa anterior se mantiene hasta tener la nueva (sin parpadeo al cambiar de formato).
        setPreview((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return url;
        });
      })
      .catch((err) => {
        console.error(err);
        if (!cancelled) setError(t('export.social.renderError'));
      });
    return () => {
      cancelled = true;
    };
  }, [open, data, format, t, i18n.language]);

  const handleOpenChange = (next) => {
    if (!next) {
      setData(null);
      setPreview((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      blobRef.current = null;
    }
    onOpenChange(next);
  };

  const currentFile = useCallback(() => {
    if (!blobRef.current) return null;
    return new File([blobRef.current], fileName(data?.competition?.name, format), { type: 'image/png' });
  }, [data, format]);

  const handleDownload = () => {
    const file = currentFile();
    if (!file) return;
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast.success(t('export.socialDone'));
  };

  const file = preview ? currentFile() : null;
  const canShare =
    Boolean(file) && typeof navigator !== 'undefined' && navigator.canShare?.({ files: [file] });

  const handleShare = async () => {
    if (!file) return;
    setBusy(true);
    try {
      await navigator.share({ files: [file], title: data?.competition?.name });
    } catch (err) {
      if (err?.name !== 'AbortError') {
        console.error(err);
        toast.error(t('export.social.shareError'));
      }
    } finally {
      setBusy(false);
    }
  };

  const { width, height } = SOCIAL_FORMATS[format];

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[95vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('export.social.title')}</DialogTitle>
          <DialogDescription>{t('export.social.description')}</DialogDescription>
        </DialogHeader>

        <Tabs value={format} onValueChange={setFormat}>
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="story">{t('export.social.story')}</TabsTrigger>
            <TabsTrigger value="post">{t('export.social.post')}</TabsTrigger>
          </TabsList>
        </Tabs>
        <p className="text-xs text-muted-foreground">
          {t(format === 'story' ? 'export.social.storyHint' : 'export.social.postHint', { width, height })}
        </p>

        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : (
          <div className="flex justify-center">
            {preview ? (
              <img
                src={preview}
                alt={t('export.social.previewAlt')}
                className="h-auto max-h-[55vh] w-auto max-w-full rounded-lg border shadow-sm"
                style={{ aspectRatio: `${width} / ${height}` }}
              />
            ) : (
              <Skeleton
                className="max-h-[55vh] w-full max-w-[300px] rounded-lg"
                style={{ aspectRatio: `${width} / ${height}` }}
              />
            )}
          </div>
        )}

        <DialogFooter className="gap-2 sm:gap-0">
          {canShare && (
            <Button variant="outline" onClick={handleShare} disabled={busy}>
              <Share2 className="size-4" />
              {t('export.social.share')}
            </Button>
          )}
          <Button onClick={handleDownload} disabled={!preview}>
            <Download className="size-4" />
            {t('export.social.download')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
