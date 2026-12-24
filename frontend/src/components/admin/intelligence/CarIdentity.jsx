import React from 'react';

/** Modelo, marca y referencia. Solo elementos de texto: puede ir dentro de un botón. */
export default function CarIdentity({ car }) {
  return (
    <span className="min-w-0 text-left">
      <span className="line-clamp-2 break-words font-medium">{car.model_name || car.reference}</span>
      <span className="block break-words text-xs font-normal text-muted-foreground">
        {car.brand_name} · <span className="font-mono">{car.reference}</span>
        {car.discontinued && ' · Descatalogado'}
      </span>
    </span>
  );
}
