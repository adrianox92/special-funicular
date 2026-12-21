import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Profile from '../../pages/Profile';
import api from '../../lib/axios';
import { PARTNER_SWAGGER_PRODUCTION_URL } from '../../utils/partnerApiUrls';
import i18n from '../../i18n';

jest.mock('../../lib/axios', () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn(), patch: jest.fn(), put: jest.fn(), delete: jest.fn() },
  invalidateApiAccessTokenCache: jest.fn(),
}));

jest.mock('../../context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'user-1', email: 'piloto@example.com' },
    logout: jest.fn(),
  }),
}));

jest.mock('../../lib/licenseAdmin', () => ({
  isLicenseAdminUser: () => false,
}));

describe('Profile API key docs links', () => {
  beforeEach(async () => {
    await i18n.loadNamespaces(['profile']);
    await i18n.changeLanguage('es');
    api.get.mockImplementation((url) => {
      if (url === '/api-keys/me') {
        return Promise.resolve({
          data: { api_key: null, key_exists: false, message: null, created_at: null },
        });
      }
      if (url === '/api-keys') {
        return Promise.resolve({ data: { keys: [], max_keys: 8 } });
      }
      if (url === '/pilot-profile') {
        return Promise.resolve({ data: { slug: '', display_name: '', enabled: false } });
      }
      if (url === '/license-account/me') {
        return Promise.resolve({ data: { is_paid: false } });
      }
      if (url === '/marketing-consent') {
        return Promise.resolve({
          data: { consented: false, given_at: null, withdrawn_at: null, source: null },
        });
      }
      if (url === '/integrations/smartrace') {
        return Promise.resolve({ data: { connected: false, pending_sessions: 0, open_session: null } });
      }
      if (url === '/oauth/connections') {
        return Promise.resolve({ data: { connections: [] } });
      }
      return Promise.reject(new Error(`unexpected GET ${url}`));
    });
  });

  test('la sección API Key enlaza a Developers y Swagger', async () => {
    render(
      <MemoryRouter>
        <Profile />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('API Key de integración')).toBeInTheDocument();
    });

    const developers = screen.getByRole('link', { name: /documentación para integradores/i });
    expect(developers).toHaveAttribute('href', '/developers');

    const swagger = screen.getByRole('link', { name: /swagger/i });
    expect(swagger).toHaveAttribute('href', PARTNER_SWAGGER_PRODUCTION_URL);
    expect(swagger).toHaveAttribute('target', '_blank');
  });
});
