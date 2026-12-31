import React from 'react';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Label } from '../ui/label';
import { GaragePhotos } from './PhotoThumb';

/** Cada vehículo del grupo con su foto, para elegir cuáles son de verdad el coche de la ficha. */
export default function VehiclePicker({ group, selected, onChange }) {
  const vehicles = group.vehicles || [];
  if (vehicles.length < 2) return null;
  const all = selected.length === vehicles.length;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium">
          Coches que se enlazan ({selected.length} de {vehicles.length})
        </p>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => onChange(all ? [] : vehicles.map((v) => v.id))}
        >
          {all ? 'Desmarcar todos' : 'Marcar todos'}
        </Button>
      </div>
      <ul aria-label="Coches del grupo" className="max-h-64 divide-y overflow-y-auto rounded-md border">
        {vehicles.map((vehicle, i) => {
          const id = `pick-vehicle-${vehicle.id}`;
          const name = vehicle.model || 'Sin modelo';
          return (
            <li key={vehicle.id} className="flex items-center gap-3 p-2">
              <Checkbox
                id={id}
                checked={selected.includes(vehicle.id)}
                onCheckedChange={(checked) =>
                  onChange(checked ? [...selected, vehicle.id] : selected.filter((v) => v !== vehicle.id))
                }
              />
              <GaragePhotos
                photos={(group.photos || []).filter((p) => p.vehicle_id === vehicle.id)}
                name={`${name}, coche ${i + 1}`}
              />
              <Label htmlFor={id} className="min-w-0 flex-1 cursor-pointer space-y-1 font-normal">
                <span className="block break-words">{name}</span>
                <span className="block break-words text-xs text-muted-foreground">
                  {[
                    vehicle.reference ? `Ref. ${vehicle.reference}` : 'Sin referencia',
                    vehicle.dorsal ? `Dorsal ${vehicle.dorsal}` : null,
                    vehicle.owner ? `Usuario ${vehicle.owner}` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </Label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
