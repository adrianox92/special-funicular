import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Car } from 'lucide-react';
import CatalogListingImage from '../CatalogListingImage';
import VehicleImageCarouselDialog from '../VehicleImageCarouselDialog';
import api from '../../lib/axios';
import { cachedStorageImageUrl } from '../../utils/cachedStorageImageUrl';
import { catalogThumbUrl } from '../../utils/catalogImageVariants';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';

const IMAGE_CLASS = 'size-full object-cover';

/** Miniatura que abre las fotos en grande. `slides`: [{ name, url, label }]. */
function PhotoThumb({ slides, label, children }) {
  const [open, setOpen] = useState(false);
  if (!slides.length) {
    return (
      <div className="flex size-16 shrink-0 items-center justify-center rounded-md border bg-muted">
        <Car className="size-5 text-muted-foreground" aria-hidden />
      </div>
    );
  }
  return (
    <>
      <Button
        type="button"
        variant="outline"
        aria-label={label}
        className="relative size-16 shrink-0 cursor-zoom-in overflow-hidden p-0"
        onClick={() => setOpen(true)}
      >
        {children}
        {slides.length > 1 && (
          <Badge variant="secondary" className="absolute bottom-0.5 right-0.5 px-1 py-0 tabular-nums">
            {slides.length}
          </Badge>
        )}
      </Button>
      <VehicleImageCarouselDialog open={open} onOpenChange={setOpen} slides={slides} />
    </>
  );
}

/**
 * Miniatura `-thumb` de una foto de garaje. Las fotos antiguas no la tienen: la primera vez que
 * falta se le pide al servidor que la cree, y solo si no puede se carga el original.
 */
function GarageThumbImage({ photo }) {
  const thumb = cachedStorageImageUrl(catalogThumbUrl(photo.url));
  const [src, setSrc] = useState(thumb);

  const handleError = async () => {
    const original = cachedStorageImageUrl(photo.url);
    if (src !== thumb) {
      setSrc(src === original ? null : original);
      return;
    }
    setSrc(null);
    try {
      await api.post('/admin/catalog-link-queue/photo-thumb', { vehicle_id: photo.vehicle_id, url: photo.url });
      // Otra URL: el 404 anterior queda 60 s en caché.
      setSrc(`${thumb}?v=1`);
    } catch {
      setSrc(original);
    }
  };

  if (!src) return <Car className="text-muted-foreground" aria-hidden />;
  return (
    <img src={src} alt="" loading="lazy" decoding="async" className={IMAGE_CLASS} onError={handleError} />
  );
}

/** Fotos que los usuarios han subido de los vehículos del grupo. */
export function GaragePhotos({ photos = [], name }) {
  const { t } = useTranslation('vehicles');
  const vehicles = [...new Set(photos.map((p) => p.vehicle_id))];
  const slides = photos.map((photo, i) => {
    const view = photo.view_type ? t(`edit.images.${photo.view_type}`) : name;
    const owner =
      vehicles.length > 1 ? ` · vehículo ${vehicles.indexOf(photo.vehicle_id) + 1} de ${vehicles.length}` : '';
    return { name: `${i}-${photo.url}`, url: photo.url, label: `${view}${owner}` };
  });
  return (
    <PhotoThumb
      slides={slides}
      label={`Ver ${slides.length === 1 ? 'la foto' : `las ${slides.length} fotos`} del garaje de ${name}`}
    >
      {photos.length > 0 && <GarageThumbImage key={photos[0].url} photo={photos[0]} />}
    </PhotoThumb>
  );
}

/** Foto de la ficha del catálogo. */
export function CatalogPhoto({ item }) {
  const name = [item.manufacturer, item.model_name].filter(Boolean).join(' · ');
  const slides = item.image_url
    ? [{ name: item.id, url: item.image_url, label: `${item.reference} · ${name}` }]
    : [];
  return (
    <PhotoThumb slides={slides} label={`Ver la foto de la ficha ${item.reference}`}>
      <CatalogListingImage imageUrl={item.image_url} sizes="64px" className={IMAGE_CLASS} />
    </PhotoThumb>
  );
}
