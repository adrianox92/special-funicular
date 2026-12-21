import { createContext, useContext } from 'react';

/**
 * Contexto ligero del onboarding (sin dependencias de Supabase ni axios) para
 * que cualquier página pueda leerlo. El proveedor vive en hooks/useOnboardingStatus.
 */
export const OnboardingContext = createContext(null);

const INERT_STATE = {
  status: null,
  steps: [],
  completedCount: 0,
  completed: false,
  dismissed: false,
  visible: false,
  dismiss: async () => {},
  loading: false,
  error: null,
  refetch: async () => {},
  firstIncompleteStep: null,
  primaryStep: null,
  needsFirstTiming: false,
  hasVehicle: false,
  hasTiming: false,
  latestVehicleId: null,
  showTips: false,
  goal: null,
  autoOpenWelcome: false,
  welcomeOpen: false,
  openWelcome: () => {},
  setWelcomeOpen: () => {},
  completeWelcome: async () => {},
};

/**
 * Estado del onboarding (checklist, bienvenida y consejos), compartido por
 * todo el shell autenticado. Fuera del proveedor devuelve un estado inerte.
 */
/**
 * Estado del onboarding (checklist, bienvenida y consejos), compartido por
 * todo el shell autenticado. Fuera del proveedor devuelve un estado inerte.
 */
export function useOnboardingStatus() {
  return useContext(OnboardingContext) || INERT_STATE;
}
