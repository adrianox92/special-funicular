import React from 'react';
import { Button } from '../ui/button';

/** Anterior y siguiente de una lista. No se ve si cabe en una página. */
export default function ListPager({ page, total, pageSize, onChange }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages === 1) return null;
  return (
    <div className="flex items-center gap-2">
      <Button type="button" variant="outline" size="sm" disabled={page <= 1} onClick={() => onChange(page - 1)}>
        Anterior
      </Button>
      <span className="text-sm text-muted-foreground tabular-nums">{page} de {pages}</span>
      <Button type="button" variant="outline" size="sm" disabled={page >= pages} onClick={() => onChange(page + 1)}>
        Siguiente
      </Button>
    </div>
  );
}
