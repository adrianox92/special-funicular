import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../lib/axios';
import { VEHICLE_TYPES } from '../../data/vehicleTypes';
import CatalogBrandSelect from '../CatalogBrandSelect';
import { Alert, AlertDescription } from '../ui/alert';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import VehiclePicker from './VehiclePicker';

const NO_TYPE = '__none__';

function formFromGroup(group) {
  return {
    reference: group?.reference ?? '',
    manufacturer_id: group?.missing_in_catalog?.manufacturer_id ?? '',
    model_name: group?.model ?? '',
    dorsal: group?.dorsal ?? '',
    commercial_release_year: '',
    vehicle_type: '',
  };
}

/** Crea la ficha de una referencia que falta, con lo que ya han escrito los usuarios. */
export default function CatalogCreateItemDialog({ group, busy, onClose, onCreated }) {
  const [form, setForm] = useState(() => formFromGroup(group));
  const [vehicleIds, setVehicleIds] = useState(() => group?.vehicle_ids ?? []);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    setForm(formFromGroup(group));
    setVehicleIds(group?.vehicle_ids ?? []);
    setError(null);
  }, [group]);

  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  const setFromInput = (key) => (e) => set(key)(e.target.value);
  const ready = form.reference.trim() && form.manufacturer_id && form.model_name.trim();
  const names = group ? [group.model, ...(group.other_models || [])].filter(Boolean) : [];
  const count = vehicleIds.length;

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const body = new FormData();
      Object.entries(form).forEach(([key, value]) => {
        if (value.trim()) body.append(key, value.trim());
      });
      const { data: item } = await api.post('/catalog/items', body);
      await onCreated(group, item, vehicleIds);
      onClose();
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'No se pudo crear la ficha');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={!!group} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Crear ficha en el catálogo</DialogTitle>
          <DialogDescription>
            Datos tomados de los garajes. Revísalos: la ficha será pública. La foto y los datos técnicos se
            añaden después en el catálogo.
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={submit}>
          <div className="grid gap-4 sm:grid-cols-2">
            <CatalogBrandSelect
              id="create-item-brand"
              value={form.manufacturer_id}
              onChange={set('manufacturer_id')}
              required
            />
            <div className="space-y-2">
              <Label htmlFor="create-item-reference">Referencia</Label>
              <Input
                id="create-item-reference"
                className="font-mono"
                value={form.reference}
                onChange={setFromInput('reference')}
                autoComplete="off"
              />
            </div>
          </div>
          {group && !group.missing_in_catalog?.manufacturer_id && (
            <p className="text-xs text-muted-foreground">
              En el garaje pone «{group.manufacturer || 'sin marca'}», que no es una marca del catálogo. Elige una
              o{' '}
              <Link to="/admin/slot-catalog" className="underline underline-offset-4">
                créala en el catálogo
              </Link>
              .
            </p>
          )}
          <div className="space-y-2">
            <Label htmlFor="create-item-model">Modelo</Label>
            <Input
              id="create-item-model"
              value={form.model_name}
              onChange={setFromInput('model_name')}
              autoComplete="off"
            />
            {names.length > 1 && (
              <div className="flex flex-wrap gap-1">
                {names.map((name) => (
                  <Button
                    key={name}
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-auto whitespace-normal px-2 py-1 text-xs font-normal"
                    onClick={() => set('model_name')(name)}
                  >
                    {name}
                  </Button>
                ))}
              </div>
            )}
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="create-item-type">Tipo</Label>
              <Select
                value={form.vehicle_type || NO_TYPE}
                onValueChange={(v) => set('vehicle_type')(v === NO_TYPE ? '' : v)}
              >
                <SelectTrigger id="create-item-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_TYPE}>Sin indicar</SelectItem>
                  {VEHICLE_TYPES.map((type) => (
                    <SelectItem key={type} value={type}>
                      {type}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="create-item-dorsal">Dorsal</Label>
              <Input id="create-item-dorsal" value={form.dorsal} onChange={setFromInput('dorsal')} autoComplete="off" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="create-item-year">Año de salida</Label>
              <Input
                id="create-item-year"
                inputMode="numeric"
                maxLength={4}
                value={form.commercial_release_year}
                onChange={setFromInput('commercial_release_year')}
                autoComplete="off"
              />
            </div>
          </div>
          {group && <VehiclePicker group={group} selected={vehicleIds} onChange={setVehicleIds} />}
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" disabled={!ready || count === 0 || saving || busy}>
              {saving || busy ? 'Creando…' : `Crear y enlazar ${count} ${count === 1 ? 'vehículo' : 'vehículos'}`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
