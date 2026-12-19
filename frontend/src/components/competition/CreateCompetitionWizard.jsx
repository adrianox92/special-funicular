import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import axios from '../../lib/axios';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select';
import { Spinner } from '../ui/spinner';
import { Switch } from '../ui/switch';
import { competitionDetailPath } from '../../utils/competitionRoutes';
import {
  CircuitField,
  DeadlineField,
  EventFields,
  FormatFields,
  HeatFormatFields,
  NameField,
  emptyCompetitionForm,
  formToPayload,
  validateCompetitionForm,
} from './settings/CompetitionFormFields';
import useCircuitOptions from './settings/useCircuitOptions';

const STEPS = ['basics', 'format', 'signup', 'pilots'];
/** Paso donde se corrige cada error de validación. */
const ERROR_STEP = { 'form.errors.name': 0, 'form.errors.slots': 1, 'form.errors.rounds': 1 };

function PilotRow({ id, title, subtitle, selected, onToggle, children }) {
  return (
    <div className="space-y-2 rounded-md border p-2">
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor={`pilot-${id}`} className="min-w-0 flex-1 cursor-pointer">
          <span className="block truncate text-sm font-medium">{title}</span>
          {subtitle ? <span className="block truncate text-xs text-muted-foreground">{subtitle}</span> : null}
        </Label>
        <Switch id={`pilot-${id}`} checked={selected} onCheckedChange={onToggle} />
      </div>
      {selected ? children : null}
    </div>
  );
}

/**
 * Asistente de creación en 4 pasos. Siempre crea la competición como borrador con una categoría
 * por defecto, para que la inscripción pública funcione desde el primer momento.
 */
export default function CreateCompetitionWizard({ open, onOpenChange }) {
  const { t } = useTranslation('competitions');
  const { t: tc } = useTranslation('common');
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [form, setForm] = useState(emptyCompetitionForm);
  const [categoryName, setCategoryName] = useState('');
  const [clubs, setClubs] = useState([]);
  const [favorites, setFavorites] = useState([]);
  const [guestMembers, setGuestMembers] = useState([]);
  const [selectedFavorites, setSelectedFavorites] = useState({});
  const [selectedGuests, setSelectedGuests] = useState({});
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState(null);
  const circuitOptions = useCircuitOptions(form.club_id);
  const defaultCategory = t('wizard.defaultCategory');

  useEffect(() => {
    if (!open) return;
    axios
      .get('/clubs/mine')
      .then((res) => setClubs(Array.isArray(res.data) ? res.data : []))
      .catch((err) => console.error('Error al cargar clubes:', err));
    axios
      .get('/favorite-pilots')
      .then((res) => setFavorites(Array.isArray(res.data) ? res.data : []))
      .catch((err) => console.error('Error al cargar favoritos:', err));
  }, [open]);

  useEffect(() => {
    setSelectedGuests({});
    if (!form.club_id) {
      setGuestMembers([]);
      return;
    }
    axios
      .get(`/clubs/${form.club_id}/guest-members`)
      .then((res) => setGuestMembers(Array.isArray(res.data?.guest_members) ? res.data.guest_members : []))
      .catch((err) => {
        console.error('Error al cargar miembros invitados:', err);
        setGuestMembers([]);
      });
  }, [form.club_id]);

  const reset = () => {
    setStep(0);
    setForm(emptyCompetitionForm());
    setCategoryName('');
    setSelectedFavorites({});
    setSelectedGuests({});
    setError(null);
  };

  const handleOpenChange = (next) => {
    if (!next && creating) return;
    if (!next) reset();
    onOpenChange(next);
  };

  const patch = (p) => setForm((f) => ({ ...f, ...p }));
  const eligibleGuests = guestMembers.filter((g) => !g.linked_user_id);

  const toggleFavorite = (fav) => {
    setSelectedFavorites((prev) => {
      const next = { ...prev };
      if (next[fav.id]) delete next[fav.id];
      else {
        const hasDefault = fav.default_vehicle_id || fav.default_vehicle_model;
        next[fav.id] = { vehicle_source: hasDefault ? 'favorite_default' : 'text', vehicle_model: '' };
      }
      return next;
    });
  };
  const toggleGuest = (guest) => {
    setSelectedGuests((prev) => {
      const next = { ...prev };
      if (next[guest.id]) delete next[guest.id];
      else next[guest.id] = { vehicle_source: 'text', vehicle_model: '' };
      return next;
    });
  };

  const validateStep = (index) => {
    const errKey = validateCompetitionForm(form);
    if (errKey && ERROR_STEP[errKey] <= index) return errKey;
    return null;
  };

  const next = () => {
    const errKey = validateStep(step);
    if (errKey) {
      setError(t(errKey));
      return;
    }
    setError(null);
    setStep((s) => Math.min(STEPS.length - 1, s + 1));
  };

  const addPilots = async (competitionId, categoryId) => {
    const favItems = Object.entries(selectedFavorites);
    const guestItems = Object.entries(selectedGuests);
    if (favItems.length) {
      const { data } = await axios.post(`/competitions/${competitionId}/participants/bulk-from-favorites`, {
        items: favItems.map(([favorite_id, cfg]) => ({
          favorite_id,
          category_id: categoryId,
          vehicle_source: cfg.vehicle_source,
          vehicle_model: cfg.vehicle_source === 'text' ? cfg.vehicle_model : undefined,
        })),
      });
      if (data?.skipped?.length) toast.warning(t('wizard.favoritesSkipped', { count: data.skipped.length }));
    }
    if (guestItems.length) {
      const { data } = await axios.post(`/competitions/${competitionId}/participants/bulk-from-guest-members`, {
        items: guestItems.map(([guest_member_id, cfg]) => ({
          guest_member_id,
          category_id: categoryId,
          vehicle_source: cfg.vehicle_source,
          vehicle_model: cfg.vehicle_source === 'text' ? cfg.vehicle_model : undefined,
        })),
      });
      if (data?.skipped?.length) toast.warning(t('guestMembers.createBulkWarning', { count: data.skipped.length }));
    }
  };

  const create = async () => {
    const errKey = validateCompetitionForm(form);
    if (errKey) {
      setError(t(errKey));
      setStep(ERROR_STEP[errKey] ?? 0);
      return;
    }
    const pilots = Object.keys(selectedFavorites).length + Object.keys(selectedGuests).length;
    if (pilots > parseInt(form.num_slots, 10)) {
      setError(t('guestMembers.slotsExceeded', { total: pilots, slots: form.num_slots }));
      return;
    }
    try {
      setCreating(true);
      setError(null);
      const { data } = await axios.post('/competitions', {
        ...formToPayload(form),
        club_id: form.club_id || null,
      });
      const competitionId = data.id;
      try {
        const cat = await axios.post(`/competitions/${competitionId}/categories`, {
          name: categoryName.trim() || defaultCategory,
        });
        if (pilots > 0) await addPilots(competitionId, cat.data.id);
      } catch (extraErr) {
        console.error('Error al preparar la competición:', extraErr);
        toast.error(extraErr.response?.data?.error || t('wizard.setupError'));
      }
      toast.success(t('wizard.created'));
      reset();
      onOpenChange(false);
      navigate(competitionDetailPath(competitionId));
    } catch (err) {
      console.error('Error al crear competición:', err);
      setError(err.response?.data?.error || t('wizard.createError'));
    } finally {
      setCreating(false);
    }
  };

  const isLast = step === STEPS.length - 1;
  const stepKey = STEPS[step];

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[min(92dvh,calc(100dvh-1rem))] max-w-lg overflow-y-auto">
        <DialogHeader className="text-left">
          <DialogTitle>{t('wizard.title')}</DialogTitle>
          <DialogDescription>
            {t('wizard.stepOf', { step: step + 1, total: STEPS.length, name: t(`wizard.steps.${stepKey}.description`) })}
          </DialogDescription>
        </DialogHeader>

        <ol className="flex items-start gap-1" aria-label={t('wizard.progress')}>
          {STEPS.map((key, i) => (
            <li key={key} className="flex-1 space-y-1">
              <button
                type="button"
                className={`block h-1.5 w-full rounded-full ${i <= step ? 'bg-primary' : 'bg-muted'}`}
                onClick={() => i < step && setStep(i)}
                disabled={i >= step}
                aria-label={t(`wizard.steps.${key}.title`)}
              />
              <span className={`block text-[11px] ${i === step ? 'font-semibold' : 'text-muted-foreground'}`}>
                {t(`wizard.steps.${key}.title`)}
              </span>
            </li>
          ))}
        </ol>

        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <div className="space-y-4">
          {stepKey === 'basics' && (
            <>
              <NameField form={form} onChange={patch} />
              <div className="space-y-2">
                <Label htmlFor="cf-club">{t('form.club')}</Label>
                <Select
                  value={form.club_id || 'none'}
                  onValueChange={(v) => patch({ club_id: v === 'none' ? '' : v, circuit_id: '' })}
                >
                  <SelectTrigger id="cf-club">
                    <SelectValue placeholder={t('form.noClub')} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">{t('form.noClub')}</SelectItem>
                    {clubs.map((club) => (
                      <SelectItem key={club.id} value={club.id}>{club.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">{t('form.clubHint')}</p>
              </div>
              <EventFields form={form} onChange={patch} hasClub={Boolean(form.club_id)} />
            </>
          )}

          {stepKey === 'format' && (
            <>
              <FormatFields form={form} onChange={patch} />
              <HeatFormatFields
                form={form}
                onChange={patch}
                circuitLanes={circuitOptions.find((c) => c.id === form.circuit_id)?.num_lanes}
              />
            </>
          )}

          {stepKey === 'signup' && (
            <>
              <CircuitField form={form} onChange={patch} circuitOptions={circuitOptions} />
              <DeadlineField form={form} onChange={patch} />
              <div className="space-y-2">
                <Label htmlFor="cf-category">{t('wizard.category')}</Label>
                <Input
                  id="cf-category"
                  value={categoryName}
                  onChange={(e) => setCategoryName(e.target.value)}
                  placeholder={defaultCategory}
                  maxLength={100}
                />
                <p className="text-xs text-muted-foreground">{t('wizard.categoryHint')}</p>
              </div>
            </>
          )}

          {stepKey === 'pilots' && (
            <div className="space-y-4">
              <p className="text-sm text-muted-foreground">{t('wizard.pilotsHint')}</p>
              <div className="space-y-2">
                <p className="text-sm font-medium">{t('wizard.favorites')}</p>
                {favorites.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    {t('wizard.noFavorites')}{' '}
                    <Link to="/pilots/favorites" className="underline">{t('wizard.createFavorite')}</Link>
                  </p>
                ) : (
                  <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                    {favorites.map((fav) => {
                      const sel = selectedFavorites[fav.id];
                      const hasDefault = Boolean(fav.default_vehicle_id || fav.default_vehicle_model);
                      const defaultLabel = fav.default_vehicle
                        ? `${fav.default_vehicle.manufacturer} ${fav.default_vehicle.model}`
                        : fav.default_vehicle_model;
                      return (
                        <PilotRow
                          key={fav.id}
                          id={`fav-${fav.id}`}
                          title={fav.display_name}
                          subtitle={hasDefault ? defaultLabel : null}
                          selected={Boolean(sel)}
                          onToggle={() => toggleFavorite(fav)}
                        >
                          {hasDefault && (
                            <Select
                              value={sel?.vehicle_source}
                              onValueChange={(v) =>
                                setSelectedFavorites((p) => ({ ...p, [fav.id]: { ...p[fav.id], vehicle_source: v } }))
                              }
                            >
                              <SelectTrigger className="h-8 text-sm">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="favorite_default">{t('wizard.vehicleDefault')}</SelectItem>
                                <SelectItem value="text">{t('wizard.vehicleOther')}</SelectItem>
                              </SelectContent>
                            </Select>
                          )}
                          {sel?.vehicle_source === 'text' && (
                            <Input
                              value={sel.vehicle_model}
                              onChange={(e) =>
                                setSelectedFavorites((p) => ({ ...p, [fav.id]: { ...p[fav.id], vehicle_model: e.target.value } }))
                              }
                              placeholder={t('guestMembers.vehicleTextPlaceholder')}
                              className="h-8 text-sm"
                            />
                          )}
                        </PilotRow>
                      );
                    })}
                  </div>
                )}
              </div>

              {form.club_id && (
                <div className="space-y-2">
                  <p className="text-sm font-medium">{t('guestMembers.createSectionTitle')}</p>
                  {eligibleGuests.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      {t('guestMembers.empty')}{' '}
                      <Link to={`/clubs/${form.club_id}`} className="underline">{t('guestMembers.emptyManageLink')}</Link>
                    </p>
                  ) : (
                    <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                      {eligibleGuests.map((guest) => {
                        const sel = selectedGuests[guest.id];
                        return (
                          <PilotRow
                            key={guest.id}
                            id={`guest-${guest.id}`}
                            title={guest.name}
                            subtitle={guest.email}
                            selected={Boolean(sel)}
                            onToggle={() => toggleGuest(guest)}
                          >
                            <Input
                              value={sel?.vehicle_model || ''}
                              onChange={(e) =>
                                setSelectedGuests((p) => ({ ...p, [guest.id]: { ...p[guest.id], vehicle_model: e.target.value } }))
                              }
                              placeholder={t('guestMembers.vehicleTextPlaceholder')}
                              className="h-8 text-sm"
                            />
                          </PilotRow>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="flex-row flex-wrap gap-2 sm:justify-between">
          <Button
            type="button"
            variant="ghost"
            className="flex-1 sm:flex-none"
            onClick={create}
            disabled={creating || isLast}
            hidden={isLast}
          >
            {t('wizard.saveDraft')}
          </Button>
          <div className="flex flex-1 justify-end gap-2">
            {step > 0 && (
              <Button type="button" variant="outline" onClick={() => setStep((s) => s - 1)} disabled={creating}>
                {tc('actions.back')}
              </Button>
            )}
            {isLast ? (
              <Button type="button" onClick={create} disabled={creating}>
                {creating ? <Spinner className="size-4" /> : null}
                {creating ? t('wizard.creating') : t('wizard.create')}
              </Button>
            ) : (
              <Button type="button" onClick={next} disabled={creating}>
                {t('wizard.next')}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
