import React from 'react';
import { render } from '@testing-library/react';
import { supabase } from '../../lib/supabase';
import AccountLocaleSync from '../../components/AccountLocaleSync';

let mockUser;
let mockLanguage;
jest.mock('../../lib/supabase', () => ({ supabase: { auth: { updateUser: jest.fn() } } }));
jest.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: mockUser }) }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ i18n: { language: mockLanguage } }) }));

beforeEach(() => {
  supabase.auth.updateUser.mockReset().mockResolvedValue({ error: null });
  mockUser = { id: 'u1', user_metadata: { locale: 'de' } };
  mockLanguage = 'es';
});

test('corrige una vez el idioma de la cuenta si la web se ve en otro', () => {
  const { rerender } = render(<AccountLocaleSync />);
  rerender(<AccountLocaleSync />);
  expect(supabase.auth.updateUser).toHaveBeenCalledTimes(1);
  expect(supabase.auth.updateUser).toHaveBeenCalledWith({ data: { locale: 'es' } });
});

test('no escribe si ya coincide ni sin sesión', () => {
  mockLanguage = 'de';
  const { rerender } = render(<AccountLocaleSync />);
  mockUser = null;
  mockLanguage = 'es';
  rerender(<AccountLocaleSync />);
  expect(supabase.auth.updateUser).not.toHaveBeenCalled();
});
