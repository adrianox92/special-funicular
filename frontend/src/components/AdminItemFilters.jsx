import React, { useEffect, useState } from 'react';
import CatalogBrandSelect from './CatalogBrandSelect';
import { Input } from './ui/input';

const DEBOUNCE_MS = 350;

/** Referencia (con espera al teclear) y marca. `idPrefix` distingue los campos en la página. */
export default function AdminItemFilters({ idPrefix, brandId, onReferenceChange, onBrandChange }) {
  const [draft, setDraft] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => onReferenceChange(draft.trim()), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [draft, onReferenceChange]);

  return (
    <>
      <Input
        id={`${idPrefix}-reference`}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder="Filtrar por referencia"
        aria-label="Filtrar por referencia"
        autoComplete="off"
        className="w-full sm:w-52"
      />
      <div className="w-full sm:w-56">
        <CatalogBrandSelect
          id={`${idPrefix}-brand`}
          showLabel={false}
          emptyOptionLabel="Todas las marcas"
          required={false}
          value={brandId}
          onChange={onBrandChange}
        />
      </div>
    </>
  );
}
