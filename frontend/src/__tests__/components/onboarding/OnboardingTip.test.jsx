import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key, opts) => (opts && 'defaultValue' in opts ? opts.defaultValue : key) }),
}));

let mockShowTips = true;
jest.mock('../../../context/OnboardingContext', () => ({
  useOnboardingStatus: () => ({ showTips: mockShowTips }),
}));

import OnboardingTip from '../../../components/onboarding/OnboardingTip';

const renderTip = () =>
  render(
    <MemoryRouter>
      <OnboardingTip id="garage" />
    </MemoryRouter>,
  );

describe('OnboardingTip', () => {
  beforeEach(() => {
    localStorage.clear();
    mockShowTips = true;
  });

  test('se muestra mientras el onboarding no ha terminado', () => {
    renderTip();
    expect(screen.getByTestId('onboarding-tip-garage')).toBeInTheDocument();
  });

  test('no se muestra cuando el onboarding ya está hecho', () => {
    mockShowTips = false;
    renderTip();
    expect(screen.queryByTestId('onboarding-tip-garage')).not.toBeInTheDocument();
  });

  test('al cerrarlo no vuelve a salir', () => {
    const { unmount } = renderTip();
    fireEvent.click(screen.getByTestId('onboarding-tip-dismiss-garage'));
    expect(screen.queryByTestId('onboarding-tip-garage')).not.toBeInTheDocument();
    unmount();
    renderTip();
    expect(screen.queryByTestId('onboarding-tip-garage')).not.toBeInTheDocument();
  });
});
