import React from 'react';
import { Button } from '../../ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '../../ui/card';
import CarIdentity from './CarIdentity';

/** Lista corta de coches con una cifra a la derecha. `figure(car)` devuelve { value, detail }. */
export default function CarRankCard({ title, description, cars, figure, empty, onOpenCar, onSeeAll }) {
  return (
    <Card className="flex min-w-0 flex-col">
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="flex-1">
        {cars.length === 0 ? (
          <p className="text-sm text-muted-foreground">{empty}</p>
        ) : (
          <ol className="-mx-2 divide-y">
            {cars.map((car) => {
              const { value, detail } = figure(car);
              return (
                <li key={car.catalog_item_id}>
                  <Button
                    type="button"
                    variant="ghost"
                    className="h-auto w-full justify-between gap-3 whitespace-normal px-2 py-2.5"
                    onClick={() => onOpenCar(car.catalog_item_id)}
                  >
                    <CarIdentity car={car} />
                    <span className="shrink-0 text-right tabular-nums">
                      <span className="block font-semibold">{value}</span>
                      <span className="block text-xs font-normal text-muted-foreground">{detail}</span>
                    </span>
                  </Button>
                </li>
              );
            })}
          </ol>
        )}
      </CardContent>
      {cars.length > 0 && (
        <CardFooter>
          <Button type="button" variant="outline" size="sm" onClick={onSeeAll}>
            Ver todos
          </Button>
        </CardFooter>
      )}
    </Card>
  );
}
