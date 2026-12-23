import React from 'react';
import { Link } from 'react-router-dom';
import { Smartphone } from 'lucide-react';
import { getStartTimingLink } from '../utils/appTimingLink';
import { Button } from './ui/button';

/** Botón que abre Slot Lap Timer con el coche (y el circuito, si lo hay) ya elegidos. */
export default function StartTimingButton({ vehicleId, circuitId, lane, children, ...props }) {
  const { href, opensApp } = getStartTimingLink({ vehicleId, circuitId, lane });
  const content = (
    <>
      <Smartphone className="size-4" aria-hidden />
      {children}
    </>
  );
  return (
    <Button asChild {...props}>
      {opensApp ? <a href={href}>{content}</a> : <Link to={href}>{content}</Link>}
    </Button>
  );
}
