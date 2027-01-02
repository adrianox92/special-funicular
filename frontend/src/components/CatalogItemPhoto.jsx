import React from 'react';
import { useTranslation } from 'react-i18next';
import { ZoomIn } from 'lucide-react';
import { CATALOG_PLACEHOLDER_PATH } from '../constants/catalogPlaceholder';
import { Button } from './ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from './ui/dialog';

/** Foto de la ficha. Se amplía al pulsar, nunca al pasar el ratón. `credit`: usuario que hizo la foto. */
export default function CatalogItemPhoto({ src, alt, title, credit }) {
  const { t } = useTranslation('catalog');

  if (!src) {
    return (
      <div className="aspect-[4/3] overflow-hidden rounded-xl border border-border bg-white">
        <img src={CATALOG_PLACEHOLDER_PATH} alt={t('detail.noImage')} className="size-full object-cover" />
      </div>
    );
  }

  const photo = (
    <Dialog>
      <div className="relative flex aspect-[4/3] items-center justify-center overflow-hidden rounded-xl border border-border bg-muted p-3 sm:p-6">
        <img src={src} alt={alt} className="max-h-full max-w-full object-contain" />
        <DialogTrigger asChild>
          <button
            type="button"
            aria-label={t('detail.zoomImage')}
            className="absolute inset-0 cursor-zoom-in rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          />
        </DialogTrigger>
        <Button asChild variant="secondary" size="sm" className="pointer-events-none absolute bottom-3 right-3">
          <span aria-hidden>
            <ZoomIn />
            {t('detail.zoomImage')}
          </span>
        </Button>
      </div>
      <DialogContent className="w-[min(96vw,64rem)] max-w-none p-4 pt-12">
        <DialogTitle className="sr-only">{title}</DialogTitle>
        <DialogDescription className="sr-only">{t('detail.imageZoomAria')}</DialogDescription>
        <img src={src} alt={alt} className="mx-auto max-h-[80dvh] max-w-full object-contain" />
      </DialogContent>
    </Dialog>
  );

  if (!credit) return photo;

  return (
    <figure className="min-w-0">
      {photo}
      <figcaption className="mt-2 break-words text-xs text-muted-foreground">
        {t('detail.imageCredit', { name: credit })}
      </figcaption>
    </figure>
  );
}
