import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import api from '../lib/axios';
import { useAuth } from '../context/AuthContext';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Switch } from './ui/switch';
import { Textarea } from './ui/textarea';
import { Alert, AlertDescription } from './ui/alert';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs';
import { VEHICLE_TYPES } from '../data/vehicleTypes';
import { MOTOR_POSITION_OPTIONS } from '../data/motorPosition';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';
import CatalogListingImage from './CatalogListingImage';
import BarcodeScanButton from './BarcodeScanButton';
import CatalogTechSpecsFields from './CatalogTechSpecsFields';
import VehicleCatalogAssist from './VehicleCatalogSuggestions';
import { applyCatalogItemToVehicleForm } from '../utils/catalogVehiclePrefill';
import {
  buildCreateVehicleFormData,
  resolveVehicleCreationSource,
  resolveVehicleSaveSource,
} from '../utils/buildCreateVehicleFormData';
import {
  emptyTechSpecForm,
  replaceTechSpecsFromCatalog,
  techSpecFormFromRow,
  validateTechSpecForm,
} from '../data/catalogTechSpecs';
import { isDebouncedCatalogGtin, parseGtin } from '../utils/barcodeGtin';
import { createScanSessionId, detectBarcodeSurface } from '../utils/barcodeSurface';

const IMAGE_FIELD_NAMES = ['front', 'left', 'right', 'rear', 'top', 'chassis', 'three_quarters'];

const REQUIRED_FIELD_KEYS = ['model', 'manufacturer', 'type'];

const AddVehicle = () => {
  const { t } = useTranslation('vehicles');
  const { t: tc } = useTranslation('common');
  const { t: tCatalog } = useTranslation('catalog');
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();

  const [entryMode, setEntryMode] = useState('manual');
  const [catalogQuery, setCatalogQuery] = useState('');
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogResults, setCatalogResults] = useState([]);
  const [catalogItemId, setCatalogItemId] = useState(null);
  const [catalogThumb, setCatalogThumb] = useState(null);
  const [catalogLinkSource, setCatalogLinkSource] = useState(null);
  const [eanLookup, setEanLookup] = useState(null);
  const [eanMiss, setEanMiss] = useState(false);
  const scanSessionId = useRef(createScanSessionId());
  const skipTypedLookup = useRef(false);

  const [vehicle, setVehicle] = useState({
    model: '',
    manufacturer: '',
    type: '',
    traction: '',
    motor_position: '',
    price: '',
    total_price: '',
    purchase_date: '',
    purchase_place: '',
    modified: false,
    digital: false,
    museo: false,
    taller: false,
    anotaciones: '',
    reference: '',
    scale_factor: 32,
    commercial_release_year: '',
    dorsal: '',
    limited_edition: false,
    limited_edition_unit_number: '',
    ...emptyTechSpecForm(),
  });
  const [images, setImages] = useState({});
  const [previews, setPreviews] = useState({});
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [draggingOver, setDraggingOver] = useState(null);

  const searchCatalog = useCallback(async (q) => {
    const trimmed = q.trim();
    if (trimmed.length < 1) {
      setCatalogResults([]);
      return;
    }
    setCatalogLoading(true);
    try {
      const { data } = await api.get('/catalog/search', { params: { q: trimmed } });
      setCatalogResults(data.items ?? []);
    } catch {
      setCatalogResults([]);
    } finally {
      setCatalogLoading(false);
    }
  }, []);

  const runEanLookup = useCallback(async (code, source) => {
    setCatalogLoading(true);
    setEanMiss(false);
    try {
      const { data } = await api.get('/catalog/lookup-ean', {
        params: {
          code,
          source,
          surface: detectBarcodeSurface(),
          scan_session_id: scanSessionId.current,
        },
      });
      if (data?.status === 'single' || data?.status === 'multiple') {
        setEanLookup({ status: data.status, items: data.items || [] });
        setCatalogResults([]);
        return;
      }
      setEanLookup(null);
      setEanMiss(data?.status === 'none');
      await searchCatalog(code);
    } catch {
      setEanLookup(null);
      setEanMiss(false);
      await searchCatalog(code);
    } finally {
      setCatalogLoading(false);
    }
  }, [searchCatalog]);

  useEffect(() => {
    if (!user || entryMode !== 'catalog') return undefined;
    const timer = setTimeout(() => {
      if (skipTypedLookup.current) {
        skipTypedLookup.current = false;
        return;
      }
      if (isDebouncedCatalogGtin(catalogQuery)) {
        runEanLookup(catalogQuery.trim(), 'typed');
        return;
      }
      setEanLookup(null);
      setEanMiss(false);
      searchCatalog(catalogQuery);
    }, 350);
    return () => clearTimeout(timer);
  }, [catalogQuery, entryMode, user, searchCatalog, runEanLookup]);

  const onBarcodeDetect = (code, source) => {
    skipTypedLookup.current = true;
    setEntryMode('catalog');
    setCatalogQuery(code);
    runEanLookup(code, source);
  };

  const onCatalogQueryBlur = () => {
    if (entryMode !== 'catalog') return;
    const parsed = parseGtin(catalogQuery);
    if (parsed && parsed.digits.length === 8) {
      runEanLookup(catalogQuery.trim(), 'typed');
    }
  };

  const dismissEanLookup = () => {
    setEanLookup(null);
    setEanMiss(false);
    searchCatalog(catalogQuery);
  };

  const applyCatalogItem = (item, linkSource = 'catalog_tab') => {
    setCatalogItemId(item.id);
    setCatalogLinkSource(linkSource);
    setCatalogThumb(item.image_url || null);
    setVehicle((prev) => ({
      ...prev,
      ...replaceTechSpecsFromCatalog(item),
      model: item.model_name || '',
      manufacturer: item.manufacturer || '',
      type: item.vehicle_type || '',
      traction: item.traction || '',
      motor_position: item.motor_position || '',
      reference: item.reference || '',
      commercial_release_year:
        item.commercial_release_year != null && item.commercial_release_year !== ''
          ? String(item.commercial_release_year)
          : '',
      dorsal: item.dorsal != null && String(item.dorsal).trim() !== '' ? String(item.dorsal).trim() : '',
      limited_edition: Boolean(item.limited_edition),
      limited_edition_unit_number: '',
    }));
    if (error) setError(null);
  };

  useEffect(() => {
    const fromCatalog = searchParams.get('catalogItemId');
    if (!user || !fromCatalog) return;
    let cancelled = false;
    (async () => {
      try {
        const { data } = await api.get(`/public/catalog/items/${encodeURIComponent(fromCatalog)}`);
        if (cancelled || !data?.id) return;
        setEntryMode('catalog');
        applyCatalogItem(data);
      } catch {
        /* ignore: user can still search manually */
      }
    })();
    return () => {
      cancelled = true;
    };
    // Prefill once when landing from catalog; applyCatalogItem is stable enough for this mount.
  }, [searchParams, user]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setVehicle((prev) => ({ ...prev, [name]: type === 'checkbox' ? checked : value }));
    if (error && REQUIRED_FIELD_KEYS.includes(name)) setError(null);
  };

  const handleFileForField = (file, field) => {
    if (!file || !file.type.startsWith('image/')) return;
    setImages((prev) => ({ ...prev, [field]: file }));
    const reader = new FileReader();
    reader.onloadend = () => setPreviews((prev) => ({ ...prev, [field]: reader.result }));
    reader.readAsDataURL(file);
  };

  const handleImageChange = (e, field) => {
    const file = e.target.files[0];
    if (file) handleFileForField(file, field);
    else {
      setImages((prev) => ({ ...prev, [field]: undefined }));
      setPreviews((prev) => ({ ...prev, [field]: undefined }));
    }
  };

  const handleDragEnter = (e, field) => {
    e.preventDefault();
    e.stopPropagation();
    setDraggingOver(field);
  };

  const handleDragLeave = (e, field) => {
    e.preventDefault();
    e.stopPropagation();
    if (!e.currentTarget.contains(e.relatedTarget)) setDraggingOver(null);
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const handleDrop = (e, field) => {
    e.preventDefault();
    e.stopPropagation();
    setDraggingOver(null);
    const file = e.dataTransfer.files[0];
    if (file) handleFileForField(file, field);
  };

  const validateRequired = () => {
    return REQUIRED_FIELD_KEYS.filter((key) => !vehicle[key]?.toString().trim());
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    const missing = validateRequired();
    if (missing.length > 0) {
      const fieldNames = missing.map((key) => t(`edit.fields.${key}`)).join(', ');
      setError(t('addPage.requiredFieldsError', { fields: fieldNames }));
      return;
    }

    const invalidSpec = validateTechSpecForm(vehicle);
    if (invalidSpec) {
      setError(tCatalog('techSpecs.invalidNumber', { field: tCatalog(`techSpecs.fields.${invalidSpec}`) }));
      return;
    }

    setSaving(true);
    try {
      const saveSource = resolveVehicleSaveSource({
        catalogItemId,
        entryMode,
        explicit: catalogLinkSource,
      });
      const formData = buildCreateVehicleFormData(vehicle, {
        catalogItemId,
        images,
        imageFieldNames: IMAGE_FIELD_NAMES,
        source: saveSource,
        creationSource: resolveVehicleCreationSource({
          catalogItemId,
          entryMode,
          explicit: catalogLinkSource,
          saveSource,
        }),
      });
      await api.post('/vehicles', formData);
      navigate('/vehicles');
    } catch (err) {
      const apiError = err.response?.data?.error;
      const userMessage =
        apiError && typeof apiError === 'string'
          ? apiError.includes('numeric')
            ? t('addPage.invalidPriceError')
            : apiError
          : t('addPage.createError');
      setError(userMessage);
    } finally {
      setSaving(false);
    }
  };

  const vehicleForm = (
    <>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>{t('addPage.vehicleData')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label>{t('edit.fields.model')}</Label>
              <Input
                name="model"
                value={vehicle.model}
                onChange={handleChange}
                className={error && !vehicle.model?.trim() ? 'border-destructive' : ''}
              />
            </div>
            <div className="space-y-2">
              <Label>{t('edit.fields.reference')}</Label>
              <Input name="reference" value={vehicle.reference ?? ''} onChange={handleChange} />
            </div>
            <div className="space-y-2">
              <Label>{t('edit.fields.manufacturer')}</Label>
              <Input
                name="manufacturer"
                value={vehicle.manufacturer}
                onChange={handleChange}
                className={error && !vehicle.manufacturer?.trim() ? 'border-destructive' : ''}
              />
            </div>
            <VehicleCatalogAssist
              manufacturer={vehicle.manufacturer}
              model={vehicle.model}
              reference={vehicle.reference}
              catalogItemId={catalogItemId}
              onSwapFields={({ model, reference }) =>
                setVehicle((prev) => ({ ...prev, model, reference }))
              }
              onSelect={(item) => {
                setVehicle((prev) => applyCatalogItemToVehicleForm(prev, item));
                setCatalogItemId(item.id);
                setCatalogLinkSource('suggest');
                setCatalogThumb(item.image_url || null);
                if (error) setError(null);
              }}
            />
            <div className="space-y-2">
              <Label>{t('addPage.commercialReleaseYear')}</Label>
              <Input
                name="commercial_release_year"
                type="number"
                inputMode="numeric"
                min={1900}
                max={2100}
                placeholder={t('addPage.commercialReleaseYearPlaceholder')}
                value={vehicle.commercial_release_year ?? ''}
                onChange={handleChange}
              />
              <p className="text-xs text-muted-foreground">{t('addPage.commercialReleaseYearHint')}</p>
            </div>
            <div className="space-y-2">
              <Label>{t('edit.fields.type')}</Label>
              <select
                className={`flex h-9 w-full rounded-md border px-3 py-2 text-sm ${
                  error && !vehicle.type?.trim() ? 'border-destructive bg-background' : 'border-input bg-background'
                }`}
                name="type"
                value={vehicle.type}
                onChange={handleChange}
              >
                <option value="">{t('edit.selectType')}</option>
                {VEHICLE_TYPES.map((typeName) => (
                  <option key={typeName} value={typeName}>{typeName}</option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label>{t('edit.fields.traction')}</Label>
              <Input name="traction" value={vehicle.traction} onChange={handleChange} />
            </div>
            <div className="space-y-2">
              <Label>{t('edit.fields.motorPosition')}</Label>
              <Select
                value={vehicle.motor_position || '__none__'}
                onValueChange={(v) =>
                  setVehicle((prev) => ({ ...prev, motor_position: v === '__none__' ? '' : v }))
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder={t('edit.optional')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">{t('edit.notSpecified')}</SelectItem>
                  {MOTOR_POSITION_OPTIONS.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>{t('edit.fields.originalPrice')}</Label>
              <Input name="price" type="number" step="0.01" value={vehicle.price} onChange={handleChange} />
            </div>
            <div className="space-y-2">
              <Label>{t('edit.fields.purchaseDate')}</Label>
              <Input name="purchase_date" type="date" value={vehicle.purchase_date} onChange={handleChange} />
            </div>
            <div className="space-y-2">
              <Label>{t('edit.fields.purchasePlace')}</Label>
              <Input name="purchase_place" value={vehicle.purchase_place ?? ''} onChange={handleChange} />
            </div>
            <div className="space-y-2">
              <Label>{t('edit.fields.dorsal')}</Label>
              <Input name="dorsal" value={vehicle.dorsal ?? ''} onChange={handleChange} placeholder={t('edit.optional')} />
            </div>
            <div className="flex items-center gap-2">
              <Switch
                checked={vehicle.limited_edition}
                onCheckedChange={(v) =>
                  setVehicle((prev) => ({
                    ...prev,
                    limited_edition: v,
                    limited_edition_unit_number: v ? prev.limited_edition_unit_number : '',
                  }))
                }
              />
              <Label>{t('edit.fields.limitedEdition')}</Label>
            </div>
            {vehicle.limited_edition && (
              <div className="space-y-2">
                <Label>{t('edit.fields.unitNumber')}</Label>
                <Input
                  name="limited_edition_unit_number"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  value={vehicle.limited_edition_unit_number ?? ''}
                  onChange={(e) => {
                    const v = e.target.value;
                    setVehicle((prev) => ({ ...prev, limited_edition_unit_number: v }));
                  }}
                  placeholder={t('edit.fields.unitNumberPlaceholder')}
                />
              </div>
            )}
            <div className="grid grid-cols-2 gap-4">
              <div className="flex items-center gap-2">
                <Switch
                  name="modified"
                  checked={vehicle.modified}
                  onCheckedChange={v => setVehicle(prev => ({ ...prev, modified: v }))}
                />
                <Label>{t('edit.fields.modified')}</Label>
              </div>
              <div className="flex items-center gap-2">
                <Switch
                  name="digital"
                  checked={vehicle.digital}
                  onCheckedChange={v => setVehicle(prev => ({ ...prev, digital: v }))}
                />
                <Label>{t('edit.fields.digital')}</Label>
              </div>
              <div className="flex items-center gap-2">
                <Switch
                  name="museo"
                  checked={vehicle.museo}
                  onCheckedChange={v => setVehicle(prev => ({ ...prev, museo: v }))}
                />
                <Label>{t('edit.fields.museum')}</Label>
              </div>
              <div className="flex items-center gap-2">
                <Switch
                  name="taller"
                  checked={vehicle.taller}
                  onCheckedChange={v => setVehicle(prev => ({ ...prev, taller: v }))}
                />
                <Label>{t('edit.fields.workshop')}</Label>
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="anotaciones">{t('edit.cards.notes')}</Label>
              <Textarea
                id="anotaciones"
                name="anotaciones"
                value={vehicle.anotaciones ?? ''}
                onChange={e => setVehicle(prev => ({ ...prev, anotaciones: e.target.value }))}
                placeholder={t('edit.fields.notesPlaceholder')}
                rows={3}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="scale_factor">{t('edit.fields.scaleFactor')}</Label>
              <Input
                id="scale_factor"
                name="scale_factor"
                type="number"
                min="1"
                max="100"
                value={vehicle.scale_factor ?? 32}
                onChange={handleChange}
                placeholder="32"
              />
              <p className="text-xs text-muted-foreground">{t('addPage.scaleHintShort')}</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{t('edit.images.title')}</CardTitle>
          </CardHeader>
          <CardContent>
            {catalogThumb && (
              <div className="mb-4 rounded-md border p-2 bg-muted/30">
                <p className="text-xs text-muted-foreground mb-1">{t('addPage.catalogImageHint')}</p>
                <CatalogListingImage imageUrl={catalogThumb} alt="" className="max-h-24 object-contain" sizes="160px" />
              </div>
            )}
            <div className="grid grid-cols-2 gap-4">
              {IMAGE_FIELD_NAMES.map((name) => {
                const label = t(`edit.images.${name}`);
                return (
                <div key={name} className="space-y-2">
                  <Label>{label}</Label>
                  <div
                    className={`border-2 border-dashed rounded-md flex flex-col items-center justify-center p-2 min-h-[120px] cursor-pointer transition-colors ${
                      draggingOver === name ? 'border-primary bg-primary/10' : 'border-muted-foreground/25 bg-muted/30 hover:bg-muted/50'
                    }`}
                    onClick={() => document.getElementById(`img-${name}`).click()}
                    onDragEnter={e => handleDragEnter(e, name)}
                    onDragLeave={e => handleDragLeave(e, name)}
                    onDragOver={handleDragOver}
                    onDrop={e => handleDrop(e, name)}
                  >
                    {previews[name] ? (
                      <img src={previews[name]} alt={label} className="max-w-full max-h-[90px] object-contain pointer-events-none" />
                    ) : (
                      <span className="text-muted-foreground text-sm">
                        {draggingOver === name ? t('edit.images.dropHere') : t('edit.images.dragOrClick')}
                      </span>
                    )}
                    <input id={`img-${name}`} type="file" accept="image/*" className="hidden" onChange={e => handleImageChange(e, name)} />
                  </div>
                </div>
              );})}
            </div>
          </CardContent>
        </Card>
      </div>
      <Card className="mt-6">
        <CardHeader>
          <CardTitle>{t('addPage.techSpecsTitle')}</CardTitle>
        </CardHeader>
        <CardContent>
          <CatalogTechSpecsFields
            form={techSpecFormFromRow(vehicle)}
            setForm={(updater) => {
              setVehicle((prev) => {
                const current = techSpecFormFromRow(prev);
                const next = typeof updater === 'function' ? updater(current) : updater;
                return { ...prev, ...next };
              });
            }}
            idPrefix="vehicle-add-tech"
          />
        </CardContent>
      </Card>
    </>
  );

  return (
    <div className="space-y-6">
      <h2 className="text-2xl font-bold">{t('addPage.title')}</h2>

      {user && (
        <Tabs value={entryMode} onValueChange={setEntryMode}>
          <TabsList>
            <TabsTrigger value="manual">{t('addPage.tabManual')}</TabsTrigger>
            <TabsTrigger value="catalog">{t('addPage.tabCatalog')}</TabsTrigger>
          </TabsList>
          <TabsContent value="manual" className="mt-0" />
          <TabsContent value="catalog" className="space-y-4 mt-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t('addPage.catalogSearchTitle')}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input
                    className="flex-1"
                    placeholder={t('addPage.catalogSearchPlaceholder')}
                    value={catalogQuery}
                    onChange={e => setCatalogQuery(e.target.value)}
                    onBlur={onCatalogQueryBlur}
                  />
                  <BarcodeScanButton onDetect={onBarcodeDetect} />
                </div>
                {catalogLoading && <p className="text-sm text-muted-foreground">{t('addPage.catalogSearching')}</p>}
                {eanMiss && (
                  <p className="text-sm text-muted-foreground">{t('addPage.scanMiss')}</p>
                )}
                {eanLookup && (eanLookup.status === 'single' || eanLookup.status === 'multiple') && (
                  <div className="space-y-2">
                    {eanLookup.status === 'multiple' && (
                      <p className="text-sm text-muted-foreground">{t('addPage.scanMultipleHint')}</p>
                    )}
                    {eanLookup.items.map((item) => (
                      <div key={item.id} className="flex items-center gap-3 rounded-md border p-3">
                        <CatalogListingImage
                          imageUrl={item.image_url}
                          alt=""
                          className="h-14 w-14 rounded object-cover"
                        />
                        <div className="min-w-0 flex-1 text-sm">
                          <p className="font-medium">{item.reference}</p>
                          <p className="truncate text-muted-foreground">
                            {item.manufacturer} {item.model_name}
                          </p>
                        </div>
                        <Button type="button" size="sm" onClick={() => applyCatalogItem(item, 'barcode_scan')}>
                          {t('addPage.scanUseItem')}
                        </Button>
                      </div>
                    ))}
                    <Button type="button" variant="ghost" size="sm" onClick={dismissEanLookup}>
                      {t('addPage.scanNotThis')}
                    </Button>
                  </div>
                )}
                {(catalogResults.length > 0 || (!eanLookup && !eanMiss && catalogQuery.trim().length >= 1 && !catalogLoading)) && (
                <ul className="max-h-56 overflow-auto border rounded-md divide-y">
                  {catalogResults.length === 0 && !eanLookup && !eanMiss && catalogQuery.trim().length >= 1 && !catalogLoading && (
                    <li className="p-3 text-sm text-muted-foreground">{t('addPage.catalogNoResults')}</li>
                  )}
                  {catalogResults.map(item => (
                    <li key={item.id}>
                      <button
                        type="button"
                        className="w-full text-left p-3 hover:bg-muted/50 text-sm"
                        onClick={() => applyCatalogItem(item)}
                      >
                        <span className="font-medium">{item.reference}</span>
                        {' — '}
                        {item.manufacturer} {item.model_name}
                        {item.vehicle_type ? (
                          <span className="text-muted-foreground"> · {item.vehicle_type}</span>
                        ) : null}
                      </button>
                    </li>
                  ))}
                </ul>
                )}
                {catalogItemId && (
                  <p className="text-xs text-muted-foreground">{t('addPage.catalogSelectedHint')}</p>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      )}

      <form onSubmit={handleSubmit}>
        {vehicleForm}
        {error && (
          <Alert variant="destructive" className="mt-4">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <div className="flex justify-end gap-2 mt-4">
          <Button type="button" variant="secondary" onClick={() => navigate('/vehicles')}>
            {tc('actions.cancel')}
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? t('edit.saving') : t('addPage.createButton')}
          </Button>
        </div>
      </form>
    </div>
  );
};

export default AddVehicle;
