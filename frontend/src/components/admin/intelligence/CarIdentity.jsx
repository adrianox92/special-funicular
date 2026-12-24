import React from 'react';
import { Car } from 'lucide-react';
import { cn } from '../../../lib/utils';
import CatalogListingImage from '../../CatalogListingImage';

/** Foto, modelo y referencia. Solo elementos de texto: puede ir dentro de un botón. */
export default function CarIdentity({ car }) {
  return (
    <span className="flex min-w-0 items-center gap-3 text-left">
      <span
        className={cn(
          'flex h-10 w-14 shrink-0 items-center justify-center overflow-hidden rounded-md border',
          car.image_url ? 'bg-white' : 'bg-muted',
        )}
      >
        {car.image_url ? (
          <CatalogListingImage imageUrl={car.image_url} sizes="56px" className="size-full object-contain" />
        ) : (
          <Car className="size-5 text-muted-foreground" aria-hidden />
        )}
      </span>
      <span className="min-w-0">
        <span className="line-clamp-2 break-words font-medium">{car.model_name || car.reference}</span>
        <span className="block break-words text-xs font-normal text-muted-foreground">
          {car.brand_name} · <span className="font-mono">{car.reference}</span>
          {car.discontinued && ' · Descatalogado'}
        </span>
      </span>
    </span>
  );
}
