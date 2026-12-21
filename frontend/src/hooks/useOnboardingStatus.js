import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useAuth } from '../context/AuthContext';
import api from '../lib/axios';
import { supabase } from '../lib/supabase';
import { OnboardingContext, useOnboardingStatus } from '../context/OnboardingContext';

export { useOnboardingStatus };

/**
 * Pasos del checklist. `modification` depende del último coche del garaje:
 * su ruta se resuelve con `resolveOnboardingStepPath`.
 */
export const ONBOARDING_STEPS = [
  { id: 'vehicle', path: '/vehicles/new', statusKey: 'hasVehicle' },
  { id: 'modification', path: '/vehicles', statusKey: 'hasModification' },
  { id: 'circuit', path: '/circuits', statusKey: 'hasCircuit' },
  { id: 'timing', path: '/session', statusKey: 'hasTiming' },
];

/**
 * Cuentas creadas antes de añadir el paso de modificación: si ya completaron
 * vehículo + circuito + tiempo no les volvemos a mostrar el checklist.
 */
export const ONBOARDING_MODIFICATION_STEP_SINCE = '2026-12-22T00:00:00Z';

export const ONBOARDING_GOALS = ['collection', 'timing', 'competitions'];

export function resolveOnboardingStepPath(step, { latestVehicleId } = {}) {
  if (step.id === 'modification' && latestVehicleId) {
    return `/vehicles/${latestVehicleId}?tab=modifications`;
  }
  return step.path;
}

/**
 * Si ya hay vehículo y ningún tiempo, el CTA es Nueva sesión (/session),
 * aunque falte el circuito: el flujo de sesión puede crearlo.
 */
export function getOnboardingPrimaryStep(steps, { hasVehicle = false, hasTiming = false } = {}) {
  if (hasVehicle && !hasTiming) {
    return steps.find((s) => s.id === 'timing') ?? null;
  }
  return steps.find((s) => !s.done) ?? null;
}

/** ¿Debe considerarse terminado el onboarding para este usuario? */
export function isOnboardingFinished(status, user) {
  if (!status) return false;
  if (status.allCompleted) return true;
  // Respuesta antigua del backend (sin allCompleted): conservar comportamiento previo.
  if (status.allCompleted === undefined) return Boolean(status.completed);
  if (!status.completed) return false;
  const createdAt = Date.parse(user?.created_at || '');
  return Number.isFinite(createdAt) && createdAt < Date.parse(ONBOARDING_MODIFICATION_STEP_SINCE);
}

/**
 * La bienvenida guiada solo aparece sola a cuentas que aún no han registrado
 * ningún tiempo, no la han visto y no han ocultado el checklist.
 */
export function shouldAutoOpenWelcome(status, user) {
  if (!user || !status) return false;
  const meta = user.user_metadata || {};
  if (meta.onboarding_welcome_seen_at || meta.onboarding_dismissed_at) return false;
  return !status.hasTiming && !isOnboardingFinished(status, user);
}

function useOnboardingState() {
  const { user, refreshUser } = useAuth();
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [welcomeOpen, setWelcomeOpen] = useState(false);

  const dismissed = Boolean(user?.user_metadata?.onboarding_dismissed_at);
  const goal = user?.user_metadata?.onboarding_goal || null;

  const refetch = useCallback(async () => {
    if (!user) {
      setStatus(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const { data } = await api.get('/onboarding/status');
      setStatus(data);
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Error');
      setStatus(null);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    refetch();
  }, [refetch]);

  const latestVehicleId = status?.latestVehicleId ?? null;

  const steps = useMemo(
    () =>
      ONBOARDING_STEPS.map((step) => ({
        id: step.id,
        path: resolveOnboardingStepPath(step, { latestVehicleId }),
        done: Boolean(status?.[step.statusKey]),
      })),
    [status, latestVehicleId],
  );

  const completedCount = steps.filter((s) => s.done).length;
  const completed = isOnboardingFinished(status, user);
  const visible = Boolean(user && !loading && status && !completed && !dismissed);
  const hasVehicle = Boolean(status?.hasVehicle);
  const hasTiming = Boolean(status?.hasTiming);
  /** Garaje listo y aún sin hábito de cronometraje: el CTA va a /session (crea circuito si hace falta). */
  const needsFirstTiming = hasVehicle && !hasTiming;
  /** Consejos de página: solo mientras el usuario está aprendiendo. */
  const showTips = Boolean(user && status && !completed);

  const updateMeta = useCallback(
    async (data) => {
      const { error: updateError } = await supabase.auth.updateUser({ data });
      if (updateError) throw updateError;
      await refreshUser();
    },
    [refreshUser],
  );

  const dismiss = useCallback(
    () => updateMeta({ onboarding_dismissed_at: new Date().toISOString() }),
    [updateMeta],
  );

  const completeWelcome = useCallback(
    async (chosenGoal) => {
      setWelcomeOpen(false);
      const data = { onboarding_welcome_seen_at: new Date().toISOString() };
      if (chosenGoal && ONBOARDING_GOALS.includes(chosenGoal)) data.onboarding_goal = chosenGoal;
      try {
        await updateMeta(data);
      } catch {
        /* si falla, como mucho volverá a salir la bienvenida */
      }
    },
    [updateMeta],
  );

  const firstIncompleteStep = steps.find((s) => !s.done) ?? null;
  const primaryStep = getOnboardingPrimaryStep(steps, { hasVehicle, hasTiming });
  const autoOpenWelcome = shouldAutoOpenWelcome(status, user);

  return {
    status,
    steps,
    completedCount,
    completed,
    dismissed,
    visible,
    dismiss,
    loading,
    error,
    refetch,
    firstIncompleteStep,
    primaryStep,
    needsFirstTiming,
    hasVehicle,
    hasTiming,
    latestVehicleId,
    showTips,
    goal,
    autoOpenWelcome,
    welcomeOpen,
    openWelcome: () => setWelcomeOpen(true),
    setWelcomeOpen,
    completeWelcome,
  };
}

export function OnboardingProvider({ children }) {
  const value = useOnboardingState();
  return React.createElement(OnboardingContext.Provider, { value }, children);
}
