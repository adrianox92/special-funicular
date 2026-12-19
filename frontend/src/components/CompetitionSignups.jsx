import React, { useState, useEffect, useMemo } from 'react';
import { Users, Check, X, User, Mail, Car, Tag, Calendar } from 'lucide-react';
import axios from '../lib/axios';
import { Button } from './ui/button';
import { Card, CardContent, CardHeader } from './ui/card';
import { Badge } from './ui/badge';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Alert, AlertDescription } from './ui/alert';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';
import { Spinner } from './ui/spinner';
import { toast } from 'sonner';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from './ui/alert-dialog';
import { useTranslation } from 'react-i18next';

const CompetitionSignups = ({ competitionId, onSignupApproved }) => {
  const { t, i18n } = useTranslation('competitions');
  const [signups, setSignups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [approving, setApproving] = useState(false);
  const [approveError, setApproveError] = useState(null);
  const [showApproveModal, setShowApproveModal] = useState(false);
  const [selectedSignup, setSelectedSignup] = useState(null);
  const [approveForm, setApproveForm] = useState({ vehicle_id: '', vehicle_model: '' });
  const [approveMode, setApproveMode] = useState('member');
  const [vehicles, setVehicles] = useState([]);
  const [rejectConfirm, setRejectConfirm] = useState({ open: false, signupId: null });

  const formatMemberVehicle = (signup) => {
    if (!signup) return '';
    if (signup.vehicles) {
      const parts = [signup.vehicles.manufacturer, signup.vehicles.model].filter(Boolean);
      return parts.join(' ');
    }
    return signup.vehicle ?? '';
  };

  const loadSignups = async () => {
    try {
      setLoading(true);
      const response = await axios.get(`/competitions/${competitionId}/signups`);
      setSignups(response.data);
      setError(null);
    } catch (err) {
      console.error('Error al cargar inscripciones:', err);
      setError(t('signups.loadError'));
    } finally {
      setLoading(false);
    }
  };

  const loadVehicles = async () => {
    try {
      const response = await axios.get('/competitions/vehicles');
      setVehicles(response.data);
    } catch (err) {
      console.error('Error al cargar vehículos:', err);
    }
  };

  useEffect(() => {
    loadSignups();
    loadVehicles();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [competitionId]);

  const pendingSignups = useMemo(() => signups.filter((s) => !s.is_waitlist), [signups]);
  const waitlistedSignups = useMemo(() => signups.filter((s) => s.is_waitlist), [signups]);

  const openApproveModal = (signup) => {
    setSelectedSignup(signup);
    setApproveForm({ vehicle_id: '', vehicle_model: signup.vehicle || '' });
    setApproveMode('member');
    setApproveError(null);
    setShowApproveModal(true);
  };

  const handleApproveSignup = async (e) => {
    e.preventDefault();
    let approveData = {};
    if (approveMode === 'member') {
      if (!selectedSignup?.vehicle_id && !(selectedSignup?.vehicle || '').trim()) {
        setApproveError(t('signups.errors.noVehicle'));
        return;
      }
      approveData = {};
    } else if (approveMode === 'organizer') {
      if (!approveForm.vehicle_id) {
        setApproveError(t('signups.errors.pickVehicle'));
        return;
      }
      approveData = { vehicle_id: approveForm.vehicle_id };
    } else if (approveMode === 'custom') {
      if (!approveForm.vehicle_model.trim()) {
        setApproveError(t('signups.errors.typeModel'));
        return;
      }
      approveData = { vehicle_model: approveForm.vehicle_model.trim() };
    }
    try {
      setApproving(true);
      setApproveError(null);
      await axios.post(
        `/competitions/${competitionId}/signups/${selectedSignup.id}/approve`,
        approveData,
      );
      setShowApproveModal(false);
      setSelectedSignup(null);
      setApproveForm({ vehicle_id: '', vehicle_model: '' });
      setApproveMode('member');
      loadSignups();
      onSignupApproved?.();
    } catch (err) {
      console.error('Error al aprobar inscripción:', err);
      setApproveError(err.response?.data?.error || t('signups.errors.approve'));
    } finally {
      setApproving(false);
    }
  };

  const handleRejectSignup = (signupId) => {
    setRejectConfirm({ open: true, signupId });
  };

  const confirmRejectSignup = async () => {
    if (!rejectConfirm.signupId) return;
    try {
      await axios.delete(`/competitions/${competitionId}/signups/${rejectConfirm.signupId}`);
      setRejectConfirm({ open: false, signupId: null });
      loadSignups();
      onSignupApproved?.();
    } catch (err) {
      console.error('Error al rechazar inscripción:', err);
      toast.error(t('signups.errors.reject'));
    }
  };

  const formatDate = (dateString) => {
    return new Date(dateString).toLocaleDateString(i18n.language, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  if (loading) {
    return (
      <Card>
        <CardHeader>
          <h6 className="font-semibold flex items-center gap-2">
            <Users className="size-4" />
            {t('signups.title')}
          </h6>
        </CardHeader>
        <CardContent className="text-center py-8">
          <Spinner className="size-6 mx-auto mb-2" />
          <p className="text-muted-foreground text-sm">{t('signups.loading')}</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <>
      <Card>
        <CardHeader>
          <h6 className="font-semibold flex items-center gap-2">
            <Users className="size-4" />
            {t('signups.pendingTitle', { count: pendingSignups.length })}
          </h6>
        </CardHeader>
        <CardContent>
          {error && (
            <Alert variant="destructive" className="mb-4">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          {pendingSignups.length === 0 ? (
            <div className="text-center py-8">
              <Users className="size-8 mx-auto text-muted-foreground mb-3" />
              <p className="text-muted-foreground">{t('signups.nonePending')}</p>
            </div>
          ) : (
            <div className="space-y-4">
              {pendingSignups.map((signup) => (
                <div
                  key={signup.id}
                  className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-4 rounded-lg border bg-card"
                >
                  <div className="flex-1 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <User className="size-4 text-primary" />
                      <strong>{signup.name}</strong>
                      <Badge variant="secondary" className="ml-auto">
                        <Calendar className="size-3 mr-1" />
                        {formatDate(signup.created_at)}
                      </Badge>
                    </div>
                    <div className="flex items-center gap-2 text-muted-foreground text-sm">
                      <Mail className="size-4" />
                      {signup.email}
                    </div>
                    <div className="flex items-center gap-2 text-muted-foreground text-sm">
                      <Car className="size-4" />
                      {formatMemberVehicle(signup) || signup.vehicle}
                      {signup.vehicle_id && (
                        <Badge variant="outline" className="ml-1">{t('signups.fromCollection')}</Badge>
                      )}
                    </div>
                    {signup.competition_categories && (
                      <div className="flex items-center gap-2 text-muted-foreground text-sm">
                        <Tag className="size-4" />
                        {signup.competition_categories.name}
                      </div>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => openApproveModal(signup)} className="flex items-center gap-1">
                      <Check className="size-4" />
                      {t('signups.approve')}
                    </Button>
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => handleRejectSignup(signup.id)}
                      className="flex items-center gap-1"
                    >
                      <X className="size-4" />
                      {t('signups.reject')}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <h6 className="font-semibold flex items-center gap-2">
            <Users className="size-4" />
            {t('signups.waitlistTitle', { count: waitlistedSignups.length })}
          </h6>
        </CardHeader>
        <CardContent>
          {waitlistedSignups.length === 0 ? (
            <p className="text-muted-foreground text-sm text-center py-6">{t('signups.waitlistEmpty')}</p>
          ) : (
            <div className="space-y-4">
              {waitlistedSignups.map((signup) => (
                <div
                  key={signup.id}
                  className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-4 rounded-lg border bg-muted/40"
                >
                  <div className="flex-1 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <User className="size-4 text-primary" />
                      <strong>{signup.name}</strong>
                      <Badge variant="outline">{t('signups.waitlistPos', { n: signup.waitlist_position ?? '—' })}</Badge>
                      <Badge variant="secondary" className="ml-auto">
                        <Calendar className="size-3 mr-1" />
                        {formatDate(signup.created_at)}
                      </Badge>
                    </div>
                    <div className="flex items-center gap-2 text-muted-foreground text-sm">
                      <Mail className="size-4" />
                      {signup.email}
                    </div>
                    <div className="flex items-center gap-2 text-muted-foreground text-sm">
                      <Car className="size-4" />
                      {formatMemberVehicle(signup) || signup.vehicle}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => handleRejectSignup(signup.id)}
                      className="flex items-center gap-1"
                    >
                      <X className="size-4" />
                      {t('signups.removeFromList')}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <AlertDialog open={rejectConfirm.open} onOpenChange={(open) => !open && setRejectConfirm({ open: false, signupId: null })}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('signups.rejectTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('signups.rejectText')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('timingsPage.cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={confirmRejectSignup} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {t('signups.reject')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={showApproveModal} onOpenChange={setShowApproveModal}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-green-600 dark:text-green-400">
              <Check className="size-5" />
              {t('signups.approveTitle')}
            </DialogTitle>
            <DialogDescription>
              {t('signups.approveText')}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleApproveSignup}>
            <div className="space-y-4 py-4">
              {approveError && (
                <Alert variant="destructive">
                  <AlertDescription>{approveError}</AlertDescription>
                </Alert>
              )}
              {selectedSignup && (
                <div className="rounded-lg border p-4 space-y-2 bg-muted/50">
                  <h6 className="font-medium">{t('signups.applicantInfo')}</h6>
                  <p className="text-sm"><strong>{t('signups.fields.name')}</strong> {selectedSignup.name}</p>
                  <p className="text-sm"><strong>{t('signups.fields.email')}</strong> {selectedSignup.email}</p>
                  <p className="text-sm">
                    <strong>{t('signups.fields.proposedVehicle')}</strong>{' '}
                    {formatMemberVehicle(selectedSignup) || selectedSignup.vehicle || '—'}
                    {selectedSignup.vehicle_id && ' (de su colección)'}
                  </p>
                  {selectedSignup.competition_categories && (
                    <p className="text-sm">
                      <strong>{t('signups.fields.category')}</strong> {selectedSignup.competition_categories.name}
                    </p>
                  )}
                </div>
              )}

              <div className="space-y-2">
                <Label>{t('signups.vehicleForCompetition')}</Label>
                <div className="flex flex-col gap-2">
                  <label className="flex items-center gap-2 cursor-pointer text-sm">
                    <input
                      type="radio"
                      name="approveMode"
                      checked={approveMode === 'member'}
                      onChange={() => setApproveMode('member')}
                      className="rounded-full"
                    />
                    {t('signups.modes.member')}
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer text-sm">
                    <input
                      type="radio"
                      name="approveMode"
                      checked={approveMode === 'organizer'}
                      onChange={() => setApproveMode('organizer')}
                      className="rounded-full"
                    />
                    {t('signups.modes.organizer')}
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer text-sm">
                    <input
                      type="radio"
                      name="approveMode"
                      checked={approveMode === 'custom'}
                      onChange={() => setApproveMode('custom')}
                      className="rounded-full"
                    />
                    {t('signups.modes.custom')}
                  </label>
                </div>
              </div>

              {approveMode === 'organizer' && (
                <div className="space-y-2">
                  <Label>{t('signups.myVehicle')}</Label>
                  <Select
                    value={approveForm.vehicle_id}
                    onValueChange={(v) => setApproveForm({ ...approveForm, vehicle_id: v })}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder={t('signups.myVehiclePlaceholder')} />
                    </SelectTrigger>
                    <SelectContent>
                      {vehicles.map((v) => (
                        <SelectItem key={v.id} value={String(v.id)}>
                          {v.manufacturer} {v.model} ({v.type})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {approveMode === 'custom' && (
                <div className="space-y-2">
                  <Label htmlFor="vehicle-model">{t('signups.customModel')}</Label>
                  <Input
                    id="vehicle-model"
                    value={approveForm.vehicle_model}
                    onChange={(e) => setApproveForm({ ...approveForm, vehicle_model: e.target.value })}
                    placeholder={t('signups.customModelPlaceholder')}
                  />
                </div>
              )}
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setShowApproveModal(false)}>{t('timingsPage.cancel')}</Button>
              <Button type="submit" disabled={approving}>
                {approving ? (
                  <>
                    <Spinner className="size-4 mr-2" />
                    {t('signups.approving')}
                  </>
                ) : (
                  <>
                    <Check className="size-4 mr-2" />
                    {t('signups.approveParticipant')}
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default CompetitionSignups;
