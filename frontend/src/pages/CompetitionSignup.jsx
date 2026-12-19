import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { Trans, useTranslation } from 'react-i18next';
import { Trophy, Users, Calendar, CalendarClock, Flag, CheckCircle, AlertTriangle, ArrowLeft, FileText, ExternalLink, MapPin } from 'lucide-react';
import { formatCompetitionEventDate } from '../utils/competitionEventInfo';
import axios from '../lib/axios';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { resolveRegulationLink } from '../utils/competitionRegulation';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Alert, AlertDescription } from '../components/ui/alert';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import { Spinner } from '../components/ui/spinner';
import CollectionVehiclePicker from '../components/CollectionVehiclePicker';

const headerImgClass =
  'h-9 w-auto max-w-[min(100%,14rem)] object-contain object-left sm:max-w-[16rem]';
const footerImgClass =
  'h-8 w-auto max-w-[min(100%,12rem)] object-contain sm:max-w-[14rem]';

const SignupLayout = ({ headerLogoSrc, headerRight, title, children }) => (
  <div className="flex min-h-screen flex-col bg-background">
    <header
      className="border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60"
      role="banner"
    >
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link to="/" className="flex shrink-0 items-center">
          <img
            key={headerLogoSrc}
            src={headerLogoSrc}
            alt="Slot Database"
            className={headerImgClass}
            decoding="async"
          />
        </Link>
        {headerRight ? <div className="flex shrink-0 items-center gap-2">{headerRight}</div> : null}
      </div>
    </header>
    {title ? (
      <div className="mx-auto w-full max-w-6xl px-4 pt-4 sm:px-6">{title}</div>
    ) : null}
    <main className="flex-1 w-full">{children}</main>
    <footer className="border-t bg-muted/50 mt-auto">
      <div className="mx-auto flex max-w-6xl justify-center px-4 py-6 sm:px-6">
        <Link to="/" className="flex shrink-0 items-center">
          <img
            key={`${headerLogoSrc}-footer`}
            src={headerLogoSrc}
            alt="Slot Database"
            className={footerImgClass}
            decoding="async"
          />
        </Link>
      </div>
    </footer>
  </div>
);

const RegulationNotice = ({ link, title }) => {
  const { t } = useTranslation('competitions');
  if (!link) return null;
  return (
    <Alert className="border-primary/30 bg-primary/5">
      <FileText className="size-4" />
      <AlertDescription className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <span>
          <strong>{title || t('categories.regulation')}:</strong> {t('signupPage.regulationNotice')}
        </span>
        <Button variant="outline" size="sm" asChild className="shrink-0">
          <a href={link.href} target="_blank" rel="noopener noreferrer">
            {link.label}
            {link.external ? <ExternalLink className="size-3.5 ml-1" /> : null}
          </a>
        </Button>
      </AlertDescription>
    </Alert>
  );
};

const CompetitionSignup = () => {
  const { t, i18n } = useTranslation('competitions');
  const { slug } = useParams();
  const navigate = useNavigate();
  const { theme } = useTheme();
  const { user } = useAuth();

  const headerLogoSrc = `${process.env.PUBLIC_URL || ''}/${
    theme === 'dark' ? 'logo-header.png' : 'logo-header-dark.png'
  }`;

  const [competition, setCompetition] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [signupResult, setSignupResult] = useState(null);
  const [status, setStatus] = useState(null);
  const [vehicles, setVehicles] = useState([]);
  const [vehicleSource, setVehicleSource] = useState('text'); // 'own' | 'text'

  const [formData, setFormData] = useState({
    name: '',
    email: '',
    category_id: '',
    vehicle: '',
    vehicle_id: '',
  });

  const loadCompetition = async () => {
    try {
      setLoading(true);
      const response = await axios.get(`/public-signup/${slug}`);
      setCompetition(response.data);
      setError(null);
    } catch (err) {
      console.error('Error al cargar competición:', err);
      if (err.response?.status === 404) {
        setError(t('publicStatusPage.notFound'));
      } else {
        setError(t('publicStatusPage.loadError'));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCompetition();
    axios.get(`/public-signup/${slug}/status`).then(res => setStatus(res.data.status)).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  useEffect(() => {
    if (!user?.id) {
      setVehicles([]);
      setVehicleSource('text');
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const { data } = await axios.get('/competitions/vehicles');
        if (cancelled) return;
        const list = Array.isArray(data) ? data : [];
        setVehicles(list);
        setVehicleSource(list.length > 0 ? 'own' : 'text');
        setFormData((prev) => ({
          ...prev,
          name: prev.name || user.user_metadata?.full_name || user.email?.split('@')[0] || '',
          email: prev.email || user.email || '',
        }));
      } catch {
        if (!cancelled) {
          setVehicles([]);
          setVehicleSource('text');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.id, user?.email, user?.user_metadata?.full_name]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.name.trim()) {
      setSubmitError(t('signupPage.errors.name'));
      return;
    }
    if (!formData.email.trim()) {
      setSubmitError(t('signupPage.errors.email'));
      return;
    }
    if (competition.categories?.length > 0 && !formData.category_id) {
      setSubmitError(t('signupPage.errors.category'));
      return;
    }
    const useOwnVehicle = Boolean(user?.id) && vehicleSource === 'own';
    if (useOwnVehicle && !formData.vehicle_id) {
      setSubmitError(t('signups.errors.pickVehicle'));
      return;
    }
    if (!useOwnVehicle && !formData.vehicle.trim()) {
      setSubmitError(t('signupPage.errors.vehicle'));
      return;
    }
    try {
      setSubmitting(true);
      setSubmitError(null);
      const payload = {
        name: formData.name,
        email: formData.email,
        category_id: formData.category_id,
      };
      if (useOwnVehicle) {
        payload.vehicle_id = formData.vehicle_id;
      } else {
        payload.vehicle = formData.vehicle.trim();
      }
      const res = await axios.post(`/public-signup/${slug}/signup`, payload);
      setSignupResult({
        waitlisted: Boolean(res.data?.waitlisted),
        position: res.data?.waitlist_position ?? null,
      });
      setShowSuccessModal(true);
      setFormData({ name: '', email: '', category_id: '', vehicle: '', vehicle_id: '' });
    } catch (err) {
      console.error('Error al enviar inscripción:', err);
      setSubmitError(err.response?.data?.error || t('signupPage.errors.submit'));
    } finally {
      setSubmitting(false);
    }
  };

  const formatDate = (dateString) => {
    return new Date(dateString).toLocaleDateString(i18n.language, {
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    });
  };

  if (loading) {
    return (
      <SignupLayout headerLogoSrc={headerLogoSrc}>
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-center px-4 py-16 sm:px-6">
          <Spinner className="size-8 mb-4" />
          <p className="text-muted-foreground">{t('timingsPage.loading')}</p>
        </div>
      </SignupLayout>
    );
  }

  if (error) {
    return (
      <SignupLayout headerLogoSrc={headerLogoSrc}>
        <div className="mx-auto max-w-2xl px-4 py-8 sm:px-6">
          <Card className="text-center py-12">
            <CardContent>
              <AlertTriangle className="size-12 mx-auto text-destructive mb-4" />
              <h4 className="mb-4">{t('signupPage.error')}</h4>
              <p className="text-muted-foreground mb-6">{error}</p>
              <Button variant="outline" onClick={() => navigate('/')} className="flex items-center gap-2 mx-auto">
                <ArrowLeft className="size-4" />
                {t('signupPage.backHome')}
              </Button>
            </CardContent>
          </Card>
        </div>
      </SignupLayout>
    );
  }

  const participantsCount = competition.participants_count ?? 0;
  const waitlistCount = competition.waitlist_count ?? 0;
  const slotsFull = participantsCount >= competition.num_slots;
  const effectiveStatus = competition.status || 'published';
  const registrationDeadlineExpired = Boolean(
    competition.registration_deadline &&
      new Date() > new Date(competition.registration_deadline),
  );
  const progressPercent = Math.min(100, (participantsCount / competition.num_slots) * 100);
  const canSignup =
    effectiveStatus === 'published' &&
    (!status || status.times_registered === 0) &&
    !registrationDeadlineExpired;

  const hasCategories = (competition.categories?.length ?? 0) > 0;
  const selectedCategory = hasCategories
    ? competition.categories.find((cat) => String(cat.id) === String(formData.category_id))
    : null;
  const categoryRegulation = selectedCategory ? resolveRegulationLink(selectedCategory) : null;
  const competitionRegulation = !hasCategories ? resolveRegulationLink(competition) : null;

  return (
    <SignupLayout
      headerLogoSrc={headerLogoSrc}
      headerRight={
        <Button variant="outline" size="sm" onClick={() => navigate('/')} className="flex items-center gap-2">
          <ArrowLeft className="size-4" />
          {t('signupPage.back')}
        </Button>
      }
      title={<h1 className="text-2xl font-bold">{t('signupPage.title')}</h1>}
    >
      <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Info card */}
          <Card className="lg:col-span-1">
            <CardHeader className="bg-primary text-primary-foreground rounded-t-lg">
              <h5 className="font-semibold flex items-center gap-2">
                <Trophy className="size-4" />
                {competition.name}
              </h5>
            </CardHeader>
            <CardContent className="pt-6">
              <div className="mb-4">
                <div className="flex items-center gap-2 text-muted-foreground mb-2">
                  <Users className="size-4" />
                  <small>
                    {t('signupPage.confirmed', { count: participantsCount, total: competition.num_slots })}
                    {waitlistCount > 0 ? ` · ${t('signupPage.waitlist', { count: waitlistCount })}` : ''}
                  </small>
                </div>
                <div className="h-2 rounded-full bg-muted overflow-hidden mb-2">
                  <div
                    className={`h-full rounded-full transition-all ${slotsFull ? 'bg-amber-600' : 'bg-primary'}`}
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
                {slotsFull && effectiveStatus === 'published' && (
                  <span className="text-sm font-medium text-amber-700 dark:text-amber-400">
                    {t('signupPage.fullWaitlist')}
                  </span>
                )}
              </div>
              <div className="space-y-2 mb-4">
                {competition.event_date ? (
                  <div className="flex items-center gap-2 text-sm font-medium">
                    <CalendarClock className="size-4" />
                    {t('signupPage.eventDate', { date: formatCompetitionEventDate(competition, i18n.language) })}
                  </div>
                ) : (
                  <div className="flex items-center gap-2 text-muted-foreground text-sm">
                    <Calendar className="size-4" />
                    {t('signupPage.created', { date: formatDate(competition.created_at) })}
                  </div>
                )}
                {competition.location && (
                  <div className="flex items-center gap-2 text-muted-foreground text-sm">
                    <MapPin className="size-4" />
                    {competition.location}
                  </div>
                )}
                {competition.registration_deadline && (
                  <div
                    className={`flex items-center gap-2 text-sm ${
                      registrationDeadlineExpired
                        ? 'text-destructive font-medium'
                        : 'text-muted-foreground'
                    }`}
                  >
                    <Calendar className="size-4" />
                    {t('signupPage.deadline', { date: formatDate(competition.registration_deadline) })}
                  </div>
                )}
                <div className="flex items-center gap-2 text-muted-foreground text-sm">
                  <Trophy className="size-4" />
                  {t('signupPage.rounds', { count: competition.rounds })}
                </div>
                {competition.circuit_name && (
                  <div className="flex items-center gap-2 text-muted-foreground text-sm">
                    <Flag className="size-4" />
                    {t('signupPage.circuit', { name: competition.circuit_name })}
                  </div>
                )}
              </div>
              {competition.categories?.length > 0 && (
                <div>
                  <h6 className="font-medium mb-2">{t('signupPage.categories')}</h6>
                  <div className="flex flex-wrap gap-2">
                    {competition.categories.map((cat) => (
                      <span
                        key={cat.id}
                        className="inline-flex items-center gap-1 rounded-md bg-secondary px-2 py-1 text-xs font-medium"
                      >
                        {cat.name}
                        {resolveRegulationLink(cat) ? <FileText className="size-3" /> : null}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Form */}
          <Card className="lg:col-span-2">
            <CardHeader>
              <h5 className="font-semibold">{t('signupPage.formTitle')}</h5>
            </CardHeader>
            <CardContent>
              {!canSignup ? (
                <Alert variant="destructive">
                  <AlertTriangle className="size-4" />
                  <AlertDescription>
                    {registrationDeadlineExpired ? (
                      <Trans t={t} i18nKey="signupPage.closed.deadline" components={{ strong: <strong /> }} />
                    ) : effectiveStatus !== 'published' ? (
                      <Trans t={t} i18nKey="signupPage.closed.status" components={{ strong: <strong /> }} />
                    ) : (
                      <Trans t={t} i18nKey="signupPage.closed.started" components={{ strong: <strong /> }} />
                    )}
                  </AlertDescription>
                </Alert>
              ) : (
                <>
                  {!hasCategories && competitionRegulation && (
                    <RegulationNotice link={competitionRegulation} />
                  )}
                  {slotsFull && (
                    <Alert className="mb-4 border-amber-600/50 bg-amber-50 dark:bg-amber-950/30">
                      <AlertTriangle className="size-4 text-amber-700" />
                      <AlertDescription>
                        <Trans t={t} i18nKey="signupPage.fullAlert" components={{ strong: <strong /> }} />
                      </AlertDescription>
                    </Alert>
                  )}
                  <form onSubmit={handleSubmit} className="space-y-4">
                  {submitError && (
                    <Alert variant="destructive">
                      <AlertDescription>{submitError}</AlertDescription>
                    </Alert>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="name">{t('signupPage.fields.name')} *</Label>
                      <Input
                        id="name"
                        value={formData.name}
                        onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                        placeholder={t('signupPage.fields.namePlaceholder')}
                        required
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="email">{t('signupPage.fields.email')} *</Label>
                      <Input
                        id="email"
                        type="email"
                        value={formData.email}
                        onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                        placeholder="tu@email.com"
                        required
                      />
                    </div>
                  </div>

                  {hasCategories ? (
                    <div className="space-y-2">
                      <Label>{t('signupPage.fields.category')} *</Label>
                      <Select
                        value={formData.category_id}
                        onValueChange={(v) => setFormData({ ...formData, category_id: v })}
                        required
                      >
                        <SelectTrigger>
                          <SelectValue placeholder={t('signupPage.fields.categoryPlaceholder')} />
                        </SelectTrigger>
                        <SelectContent>
                          {competition.categories.map((cat) => (
                            <SelectItem key={cat.id} value={String(cat.id)}>{cat.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <p className="text-sm text-muted-foreground">{t('signupPage.fields.categoryHelp')}</p>
                      {categoryRegulation && (
                        <RegulationNotice
                          link={categoryRegulation}
                          title={t('signupPage.categoryRegulation', { name: selectedCategory?.name || '' })}
                        />
                      )}
                    </div>
                  ) : (
                    <Alert>
                      <AlertDescription>
                        {t('signupPage.noCategories')}
                      </AlertDescription>
                    </Alert>
                  )}

                  <div className="space-y-2">
                    <Label htmlFor="vehicle">{t('signupPage.fields.vehicle')} *</Label>
                    {user?.id ? (
                      <>
                        <div className="flex flex-wrap gap-4">
                          <label className="flex items-center gap-2 cursor-pointer">
                            <input
                              type="radio"
                              name="signupVehicleSource"
                              checked={vehicleSource === 'own'}
                              onChange={() => setVehicleSource('own')}
                              className="rounded-full"
                            />
                            {t('signupPage.fields.fromCollection')}
                          </label>
                          <label className="flex items-center gap-2 cursor-pointer">
                            <input
                              type="radio"
                              name="signupVehicleSource"
                              checked={vehicleSource === 'text'}
                              onChange={() => setVehicleSource('text')}
                              className="rounded-full"
                            />
                            {t('signupPage.fields.other')}
                          </label>
                        </div>
                        {vehicleSource === 'own' ? (
                          vehicles.length > 0 ? (
                            <CollectionVehiclePicker
                              id="vehicle"
                              vehicles={vehicles}
                              value={formData.vehicle_id}
                              onChange={(v) => setFormData({ ...formData, vehicle_id: v })}
                            />
                          ) : (
                            <p className="text-sm text-muted-foreground">
                              {t('signupPage.fields.noVehicles')}
                            </p>
                          )
                        ) : (
                          <Input
                            id="vehicle"
                            value={formData.vehicle}
                            onChange={(e) => setFormData({ ...formData, vehicle: e.target.value })}
                            placeholder={t('signupPage.fields.vehiclePlaceholder')}
                          />
                        )}
                      </>
                    ) : (
                      <>
                        <Input
                          id="vehicle"
                          value={formData.vehicle}
                          onChange={(e) => setFormData({ ...formData, vehicle: e.target.value })}
                          placeholder={t('signupPage.fields.vehiclePlaceholder')}
                          required
                        />
                        <p className="text-sm text-muted-foreground">
                          <Trans t={t} i18nKey="signupPage.fields.loginHint" components={{ login: <Link to="/login" className="underline" /> }} />
                        </p>
                      </>
                    )}
                  </div>

                  <Button
                    type="submit"
                    size="lg"
                    className="w-full flex items-center justify-center gap-2"
                    disabled={submitting}
                  >
                    {submitting ? (
                      <>
                        <Spinner className="size-4" />
                        {t('signupPage.sending')}
                      </>
                    ) : (
                      <>
                        <CheckCircle className="size-4" />
                        {slotsFull ? t('signupPage.joinWaitlist') : t('signupPage.submit')}
                      </>
                    )}
                  </Button>
                </form>
                </>
              )}
            </CardContent>
          </Card>
        </div>

        <Dialog
          open={showSuccessModal}
          onOpenChange={(open) => {
            setShowSuccessModal(open);
            if (!open) setSignupResult(null);
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-green-600 dark:text-green-400">
                <CheckCircle className="size-5" />
                {signupResult?.waitlisted ? t('signupPage.success.waitlistTitle') : t('signupPage.success.title')}
              </DialogTitle>
              <DialogDescription>
                {signupResult?.waitlisted ? (
                  <Trans t={t} i18nKey="signupPage.success.waitlistText" values={{ position: signupResult.position ?? '—' }} components={{ strong: <strong /> }} />
                ) : (
                  t('signupPage.success.text')
                )}
              </DialogDescription>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">
              <strong>{t('signupPage.success.competition')}</strong> {competition?.name}
            </p>
            <DialogFooter>
              <Button variant="outline" onClick={() => setShowSuccessModal(false)}>{t('publicStatusPage.close')}</Button>
              <Button onClick={() => navigate('/')}>{t('signupPage.backHome')}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </SignupLayout>
  );
};

export default CompetitionSignup;
