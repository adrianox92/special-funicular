import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import api from '../../lib/axios';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Spinner } from '../ui/spinner';
import CatalogTechSpecsFields from '../CatalogTechSpecsFields';
import {
  appendTechSpecsToFormData,
  techSpecFormFromRow,
  validateTechSpecForm,
} from '../../data/catalogTechSpecs';

const READONLY_FIELDS = [
  { key: 'spec_motor', i18n: 'motor' },
  { key: 'spec_pinion_gear', i18n: 'pinionGear' },
  { key: 'spec_front_wheels', i18n: 'frontWheels' },
  { key: 'spec_rear_wheels', i18n: 'rearWheels' },
];

export default function VehicleCatalogDatasheet({ catalogItemId }) {
  const { t } = useTranslation('vehicles');
  const { t: tCatalog } = useTranslation('catalog');
  const [item, setItem] = useState(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(() => techSpecFormFromRow({}));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!catalogItemId) {
      setItem(null);
      return undefined;
    }
    let cancelled = false;
    (async () => {
      try {
        const { data } = await api.get(`/public/catalog/items/${encodeURIComponent(catalogItemId)}`);
        if (!cancelled) setItem(data?.id ? data : null);
      } catch {
        if (!cancelled) setItem(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [catalogItemId]);

  if (!catalogItemId || !item) return null;

  const openSuggest = () => {
    setForm(techSpecFormFromRow(item));
    setOpen(true);
  };

  const submitSuggest = async (e) => {
    e.preventDefault();
    const invalid = validateTechSpecForm(form);
    if (invalid) {
      toast.error(
        tCatalog('techSpecs.invalidNumber', {
          field: tCatalog(`techSpecs.fields.${invalid}`),
        }),
      );
      return;
    }
    setSaving(true);
    try {
      const fd = new FormData();
      appendTechSpecsToFormData(fd, form);
      await api.post(`/catalog/items/${encodeURIComponent(catalogItemId)}/change-requests`, fd);
      toast.success(tCatalog('detail.suggestSent'));
      setOpen(false);
    } catch (err) {
      toast.error(err.response?.data?.error || err.message || tCatalog('detail.suggestSendError'));
    } finally {
      setSaving(false);
    }
  };

  const empty = t('edit.specs.catalogDatasheetEmpty');

  return (
    <div className="mb-4 rounded-md border bg-muted/30 p-3" data-testid="catalog-datasheet-readonly">
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {READONLY_FIELDS.map((field) => {
          const raw = item[field.key];
          const value = raw == null || String(raw).trim() === '' ? empty : String(raw).trim();
          return (
            <div key={field.key}>
              <dt className="text-xs font-medium text-muted-foreground">
                {tCatalog(`techSpecs.fields.${field.i18n}`)}
              </dt>
              <dd className="text-sm text-foreground">{value}</dd>
            </div>
          );
        })}
      </dl>
      <Button type="button" variant="outline" size="sm" className="mt-3" onClick={openSuggest}>
        {t('edit.specs.catalogDatasheetSuggest')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t('edit.specs.catalogDatasheetSuggest')}</DialogTitle>
          </DialogHeader>
          <form onSubmit={submitSuggest} className="space-y-3 py-2">
            <CatalogTechSpecsFields form={form} setForm={setForm} idPrefix="vehicle-catalog-suggest" />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                {tCatalog('detail.cancel')}
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? (
                  <>
                    <Spinner className="size-4 mr-2" />
                    {tCatalog('detail.sending')}
                  </>
                ) : (
                  tCatalog('detail.send')
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
