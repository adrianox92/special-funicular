import React, { useId } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../lib/axios';
import { Checkbox } from './ui/checkbox';
import { Input } from './ui/input';
import { Label } from './ui/label';

export const CREDIT_NAME_MAX = 60;

/**
 * El usuario dice que la foto es suya y con qué nombre quiere salir en la ficha.
 * `value`: null si no lo ha marcado; si no, el nombre.
 */
export default function CatalogOwnPhotoField({ value, onChange }) {
  const { t } = useTranslation('catalog');
  const id = useId();
  const own = value !== null;

  const toggle = async (checked) => {
    if (checked !== true) {
      onChange(null);
      return;
    }
    onChange('');
    try {
      const { data } = await api.get('/catalog/image-credit-name');
      if (data?.name) onChange((current) => (current === '' ? data.name : current));
    } catch {
      /* Sin nombre guardado: lo escribe el usuario. */
    }
  };

  return (
    <div className="space-y-3 rounded-lg border p-3">
      <div className="flex items-start gap-2">
        <Checkbox id={`${id}-own`} className="mt-0.5" checked={own} onCheckedChange={toggle} />
        <Label htmlFor={`${id}-own`} className="cursor-pointer leading-snug">
          {t('ownPhoto.label')}
        </Label>
      </div>
      {own ? (
        <div className="space-y-2">
          <Label htmlFor={`${id}-name`}>{t('ownPhoto.name')}</Label>
          <Input
            id={`${id}-name`}
            required
            maxLength={CREDIT_NAME_MAX}
            pattern="[^@]*"
            title={t('ownPhoto.noEmail')}
            value={value}
            onChange={(e) => onChange(e.target.value)}
          />
          <p className="break-words text-xs text-muted-foreground">
            {t('ownPhoto.hint', { name: value.trim() || '…' })}
          </p>
        </div>
      ) : null}
    </div>
  );
}
