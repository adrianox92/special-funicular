jest.mock('../lib/supabase', () => ({ supabase: { auth: { updateUser: jest.fn() } } }));
jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: null, refreshUser: jest.fn() }),
}));
jest.mock('../lib/axios', () => ({
  __esModule: true,
  default: { get: jest.fn() },
  invalidateApiAccessTokenCache: jest.fn(),
}));

import {
  ONBOARDING_STEPS,
  isOnboardingFinished,
  resolveOnboardingStepPath,
  shouldAutoOpenWelcome,
} from '../hooks/useOnboardingStatus';

const NEW_USER = { created_at: '2027-01-05T10:00:00Z', user_metadata: {} };
const OLD_USER = { created_at: '2025-03-01T10:00:00Z', user_metadata: {} };

describe('reglas del onboarding', () => {
  test('el checklist incluye la primera modificación tras el vehículo', () => {
    expect(ONBOARDING_STEPS.map((s) => s.id)).toEqual(['vehicle', 'modification', 'circuit', 'timing']);
  });

  test('la modificación abre la pestaña Modificaciones del último coche', () => {
    const step = ONBOARDING_STEPS.find((s) => s.id === 'modification');
    expect(resolveOnboardingStepPath(step, { latestVehicleId: 'abc' })).toBe('/vehicles/abc?tab=modifications');
    expect(resolveOnboardingStepPath(step, {})).toBe('/vehicles');
  });

  test('cuentas antiguas con vehículo, circuito y tiempo no vuelven a ver el checklist', () => {
    const status = { completed: true, allCompleted: false };
    expect(isOnboardingFinished(status, OLD_USER)).toBe(true);
    expect(isOnboardingFinished(status, NEW_USER)).toBe(false);
    expect(isOnboardingFinished({ completed: true, allCompleted: true }, NEW_USER)).toBe(true);
  });

  test('respuesta antigua del backend sin allCompleted mantiene el comportamiento previo', () => {
    expect(isOnboardingFinished({ completed: true }, NEW_USER)).toBe(true);
    expect(isOnboardingFinished({ completed: false }, NEW_USER)).toBe(false);
  });

  test('la bienvenida solo se abre sola a cuentas sin tiempos que no la han visto', () => {
    const fresh = { hasTiming: false, completed: false, allCompleted: false };
    expect(shouldAutoOpenWelcome(fresh, NEW_USER)).toBe(true);
    expect(shouldAutoOpenWelcome({ ...fresh, hasTiming: true }, NEW_USER)).toBe(false);
    expect(
      shouldAutoOpenWelcome(fresh, { ...NEW_USER, user_metadata: { onboarding_welcome_seen_at: 'x' } }),
    ).toBe(false);
    expect(
      shouldAutoOpenWelcome(fresh, { ...NEW_USER, user_metadata: { onboarding_dismissed_at: 'x' } }),
    ).toBe(false);
    expect(shouldAutoOpenWelcome(null, NEW_USER)).toBe(false);
  });
});
