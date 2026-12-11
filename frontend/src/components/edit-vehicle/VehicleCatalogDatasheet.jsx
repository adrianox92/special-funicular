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
  CATALOG_TECH_SPEC_AXLE_LENGTH_PAIR,
  CATALOG_TECH_SPEC_LEAD_TEXT_KEYS,
  CATALOG_TECH_SPEC_LIGHT_FIELDS,
  CATALOG_TECH_SPEC_NUM_FIELDS,
  CATALOG_TECH_SPEC_RIM_FIELDS,
  CATALOG_TECH_SPEC_TEXT_FIELDS,
  formatTechSpecNumber,
  labelCatalogTechSpecRim,
  labelCatalogTechSpecSystem,
  resolveTechSpecAxleLengthMm,
  techSpecFormFromRow,
  validateTechSpecForm,
} from '../../data/catalogTechSpecs';

const TEXT_BY_KEY = Object.fromEntries(CATALOG_TECH_SPEC_TEXT_FIELDS.map((f) => [f.key, f]));
const NUM_BY_KEY = Object.fromEntries(CATALOG_TECH_SPEC_NUM_FIELDS.map((f) => [f.key, f]));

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
  const label = (i18nKey) => tCatalog(`techSpecs.fields.${i18nKey}`);
  const textValue = (key) => {
    const raw = item[key];
    return raw == null || String(raw).trim() === '' ? empty : String(raw).trim();
  };
  const numValue = (key) => formatTechSpecNumber(item[key]) || empty;
  const axleValue = (side) => {
    const n = resolveTechSpecAxleLengthMm(item, side);
    return formatTechSpecNumber(n) || empty;
  };
  const magnetValue = () => {
    if (item.spec_magnet === true) return tCatalog('techSpecs.yes');
    if (item.spec_magnet === false) return tCatalog('techSpecs.no');
    return empty;
  };

  const cell = (key, i18nKey, value) => (
    <div key={key}>
      <dt className="text-xs font-medium text-muted-foreground">{label(i18nKey)}</dt>
      <dd className="text-sm text-foreground">{value}</dd>
    </div>
  );

  return (
    <div data-testid="catalog-datasheet-readonly">
      <p className="mb-3 text-sm text-muted-foreground">{t('edit.specs.catalogDatasheetHelp')}</p>
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {CATALOG_TECH_SPEC_TEXT_FIELDS.filter((f) => CATALOG_TECH_SPEC_LEAD_TEXT_KEYS.includes(f.key)).map((f) =>
          cell(f.key, f.i18n, textValue(f.key)),
        )}
        {cell('spec_system', 'system', labelCatalogTechSpecSystem(item.spec_system, tCatalog) || empty)}
        {['spec_length_mm', 'spec_height_mm', 'spec_wheelbase_mm'].map((key) =>
          cell(key, NUM_BY_KEY[key].i18n, numValue(key)),
        )}
        {CATALOG_TECH_SPEC_AXLE_LENGTH_PAIR.map((key, index) =>
          cell(key, NUM_BY_KEY[key].i18n, axleValue(index === 0 ? 'front' : 'rear')),
        )}
        {cell('spec_weight_g', 'weightG', numValue('spec_weight_g'))}
        {cell('spec_magnet', 'magnet', magnetValue())}
        {cell('spec_motor', TEXT_BY_KEY.spec_motor.i18n, textValue('spec_motor'))}
        {cell('spec_pinion_gear', TEXT_BY_KEY.spec_pinion_gear.i18n, textValue('spec_pinion_gear'))}
        {cell('spec_front_wheels', TEXT_BY_KEY.spec_front_wheels.i18n, textValue('spec_front_wheels'))}
        {cell('spec_rear_wheels', TEXT_BY_KEY.spec_rear_wheels.i18n, textValue('spec_rear_wheels'))}
        {cell(
          'spec_front_rim',
          CATALOG_TECH_SPEC_RIM_FIELDS[0].i18n,
          labelCatalogTechSpecRim(item.spec_front_rim, tCatalog) || empty,
        )}
        {cell('spec_front_rim_diameter_mm', 'frontRimDiameterMm', numValue('spec_front_rim_diameter_mm'))}
        {cell(
          'spec_rear_rim',
          CATALOG_TECH_SPEC_RIM_FIELDS[1].i18n,
          labelCatalogTechSpecRim(item.spec_rear_rim, tCatalog) || empty,
        )}
        {cell('spec_rear_rim_diameter_mm', 'rearRimDiameterMm', numValue('spec_rear_rim_diameter_mm'))}
        {CATALOG_TECH_SPEC_LIGHT_FIELDS.map((f) =>
          cell(f.key, f.i18n, item[f.key] === true ? tCatalog('techSpecs.yes') : tCatalog('techSpecs.no')),
        )}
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
