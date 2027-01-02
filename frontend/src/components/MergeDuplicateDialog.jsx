import React, { useEffect, useState } from 'react';
import { CheckCircle2, Circle } from 'lucide-react';
import { toast } from 'sonner';
import api from '../lib/axios';
import { CatalogPhoto } from './admin/PhotoThumb';
import { Alert, AlertDescription } from './ui/alert';
import { Button } from './ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Spinner } from './ui/spinner';

const errorText = (e, fallback) => e.response?.data?.error || e.message || fallback;
const cars = (n) => (n === 1 ? '1 coche de usuarios' : `${Number(n).toLocaleString('es-ES')} coches de usuarios`);

function Option({ checked, onSelect, label, children }) {
  const Icon = checked ? CheckCircle2 : Circle;
  return (
    <Button
      type="button"
      role="radio"
      aria-checked={checked}
      aria-label={label}
      variant="outline"
      onClick={onSelect}
      className={`h-auto min-w-0 items-start justify-start gap-2 whitespace-normal p-2 text-left font-normal ${
        checked ? 'border-primary' : 'text-muted-foreground'
      }`}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1 break-words">{children}</span>
    </Button>
  );
}

/**
 * Une las dos fichas de un aviso de repetida.
 * @param {{ id: string }} issue
 * @param {() => void} onMerged
 */
export default function MergeDuplicateDialog({ issue, onClose, onMerged }) {
  const [options, setOptions] = useState(null);
  const [error, setError] = useState('');
  const [keep, setKeep] = useState(0);
  const [picks, setPicks] = useState({});
  const [saving, setSaving] = useState(false);
  const url = `/admin/catalog-quality/issues/${issue.id}/merge`;

  useEffect(() => {
    let active = true;
    api.get(url)
      .then(({ data }) => {
        if (!active) return;
        setOptions(data);
        setKeep(data.items.findIndex((item) => item.id === data.suggested));
      })
      .catch((e) => active && setError(errorText(e, 'No se pudieron comparar las fichas')));
    return () => { active = false; };
  }, [url]);

  const choices = options?.fields.filter(({ values }) => values[0] != null && values[1] != null) ?? [];
  const filled = options?.fields.filter(({ values }) => values[keep] == null) ?? [];
  const kept = options?.items[keep];
  const dropped = options?.items[1 - keep];

  const merge = async () => {
    setSaving(true);
    setError('');
    try {
      const take = choices.map(({ field }) => field).filter((field) => (picks[field] ?? keep) !== keep);
      await api.post(url, { keep: kept.id, take });
      toast.success(`Unidas en ${kept.reference}`);
      onMerged();
    } catch (e) {
      setError(errorText(e, 'No se pudieron unir'));
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Unificar fichas</DialogTitle>
          <DialogDescription>Elige la que se queda. La otra se borra y todo lo suyo pasa a ella.</DialogDescription>
        </DialogHeader>
        {error ? <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert> : null}
        {!options && !error ? <Spinner className="mx-auto" /> : null}
        {options ? (
          <>
            <div role="radiogroup" aria-label="Ficha que se queda" className="grid gap-2 sm:grid-cols-2">
              {options.items.map((item, i) => (
                <Option
                  key={item.id}
                  checked={keep === i}
                  label={`Se queda ${item.reference}`}
                  onSelect={() => { setKeep(i); setPicks({}); }}
                >
                  <span className="block font-medium text-foreground">{item.reference}</span>
                  <span className="block">{item.manufacturer} · {item.model_name}</span>
                  <span className="block text-xs text-muted-foreground">{cars(item.vehicles)}</span>
                </Option>
              ))}
            </div>
            {choices.length ? (
              <section className="space-y-3" aria-label="Datos distintos">
                <p className="text-sm font-medium">No coinciden en esto. Elige qué se guarda:</p>
                {choices.map(({ field, label, values }) => (
                  <div key={field} role="radiogroup" aria-label={label} className="space-y-1">
                    <p className="text-xs text-muted-foreground">{label}</p>
                    <div className="grid grid-cols-2 gap-2">
                      {values.map((value, i) => {
                        const { id, reference } = options.items[i];
                        const option = (
                          <Option
                            key={id}
                            checked={(picks[field] ?? keep) === i}
                            label={`${label}: ${field === 'image_url' ? `la de ${reference}` : value}`}
                            onSelect={() => setPicks((before) => ({ ...before, [field]: i }))}
                          >
                            {field === 'image_url' ? `La de ${reference}` : value}
                          </Option>
                        );
                        return field !== 'image_url' ? option : (
                          <div key={id} className="grid min-w-0 content-start gap-2">
                            <CatalogPhoto item={options.items[i]} />
                            {option}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </section>
            ) : null}
            {filled.length ? (
              <p className="break-words text-sm">
                Se completa con la otra ficha: {filled.map(({ field, label, values }) => (
                  field === 'image_url' ? 'foto' : `${label.toLowerCase()} (${values[1 - keep]})`
                )).join(', ')}.
              </p>
            ) : null}
            <p className="text-sm text-muted-foreground">
              {dropped.reference} queda como referencia alternativa y su enlace lleva a esta ficha. No se puede deshacer.
            </p>
          </>
        ) : null}
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button type="button" onClick={merge} disabled={!options || saving}>
            {saving ? 'Uniendo…' : 'Unificar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
