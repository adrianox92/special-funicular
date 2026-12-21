import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ImageUp, Shield, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import axios from '../lib/axios';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import { Button } from './ui/button';
import { Label } from './ui/label';

const ACCEPT = 'image/png,image/jpeg,image/webp,image/svg+xml';
const MAX_BYTES = 5 * 1024 * 1024;

/**
 * Logo del club: se sube al momento (no depende del botón Guardar de la ficha).
 * Sale en la imagen «Para redes» de las competiciones del club.
 */
export default function ClubLogoField({ clubId, logoUrl, onChanged }) {
  const { t } = useTranslation('clubs');
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(false);

  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > MAX_BYTES) {
      toast.error(t('detail.logoTooBig'));
      return;
    }
    const form = new FormData();
    form.append('logo', file);
    setBusy(true);
    try {
      const res = await axios.post(`/clubs/${clubId}/logo`, form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      toast.success(t('detail.logoSaved'));
      onChanged?.(res.data);
    } catch (err) {
      toast.error(err.response?.data?.error || t('detail.logoError'));
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async () => {
    setBusy(true);
    try {
      const res = await axios.delete(`/clubs/${clubId}/logo`);
      toast.success(t('detail.logoRemoved'));
      onChanged?.(res.data);
    } catch (err) {
      toast.error(err.response?.data?.error || t('detail.logoError'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      <Label>{t('detail.logoLabel')}</Label>
      <div className="flex items-center gap-4">
        <Avatar className="size-16 rounded-lg border bg-white">
          {logoUrl ? <AvatarImage src={logoUrl} alt={t('detail.logoAlt')} className="object-contain p-1" /> : null}
          <AvatarFallback className="rounded-lg">
            <Shield className="size-6 text-muted-foreground" />
          </AvatarFallback>
        </Avatar>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => inputRef.current?.click()}>
            <ImageUp className="size-4" />
            {logoUrl ? t('detail.logoChange') : t('detail.logoUpload')}
          </Button>
          {logoUrl ? (
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={handleRemove}>
              <Trash2 className="size-4" />
              {t('detail.logoRemove')}
            </Button>
          ) : null}
        </div>
        <input ref={inputRef} type="file" accept={ACCEPT} className="hidden" onChange={handleFile} />
      </div>
      <p className="text-xs text-muted-foreground">{t('detail.logoHint')}</p>
    </div>
  );
}
