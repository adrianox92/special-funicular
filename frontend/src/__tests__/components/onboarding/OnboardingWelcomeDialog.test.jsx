import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const mockNavigate = jest.fn();
jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useNavigate: () => mockNavigate,
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key, opts) => (opts?.current ? `${key}:${opts.current}/${opts.total}` : key) }),
}));

const mockCompleteWelcome = jest.fn();
const mockSetWelcomeOpen = jest.fn();
let mockState;

jest.mock('../../../context/OnboardingContext', () => ({
  useOnboardingStatus: () => mockState,
}));

import OnboardingWelcomeDialog, { WELCOME_SLIDES } from '../../../components/onboarding/OnboardingWelcomeDialog';

function renderDialog() {
  return render(
    <MemoryRouter>
      <OnboardingWelcomeDialog />
    </MemoryRouter>,
  );
}

describe('OnboardingWelcomeDialog', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockState = {
      welcomeOpen: true,
      setWelcomeOpen: mockSetWelcomeOpen,
      autoOpenWelcome: false,
      completeWelcome: mockCompleteWelcome,
      loading: false,
    };
  });

  test('recorre los conceptos y termina con la elección de objetivo', () => {
    renderDialog();
    expect(screen.getByTestId('onboarding-welcome')).toHaveAttribute('data-slide', 'welcome');
    for (let i = 1; i < WELCOME_SLIDES.length; i += 1) {
      fireEvent.click(screen.getByTestId('onboarding-welcome-next'));
      expect(screen.getByTestId('onboarding-welcome')).toHaveAttribute('data-slide', WELCOME_SLIDES[i].id);
    }
    expect(screen.queryByTestId('onboarding-welcome-next')).not.toBeInTheDocument();
  });

  test('elegir «Registrar mis tiempos» guarda el objetivo y lleva a Nueva sesión', () => {
    renderDialog();
    for (let i = 1; i < WELCOME_SLIDES.length; i += 1) {
      fireEvent.click(screen.getByTestId('onboarding-welcome-next'));
    }
    fireEvent.click(screen.getByTestId('onboarding-goal-timing'));
    expect(mockCompleteWelcome).toHaveBeenCalledWith('timing');
    expect(mockNavigate).toHaveBeenCalledWith('/session');
  });

  test('«Ahora no» cierra sin objetivo', () => {
    renderDialog();
    fireEvent.click(screen.getByText('welcome.skip'));
    expect(mockCompleteWelcome).toHaveBeenCalledWith(null);
  });

  test('se abre sola cuando toca', () => {
    mockState = { ...mockState, welcomeOpen: false, autoOpenWelcome: true };
    renderDialog();
    expect(mockSetWelcomeOpen).toHaveBeenCalledWith(true);
  });
});
