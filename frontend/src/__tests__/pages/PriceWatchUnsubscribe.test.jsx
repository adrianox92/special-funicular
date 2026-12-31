import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import api from '../../lib/axios';
import PriceWatchUnsubscribe from '../../pages/PriceWatchUnsubscribe';

jest.mock('../../lib/axios', () => ({ __esModule: true, default: { post: jest.fn() } }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key) => key }) }));

const open = (url) => render(
  <MemoryRouter initialEntries={[url]}><PriceWatchUnsubscribe /></MemoryRouter>,
);

test('solo da de baja al confirmar', async () => {
  api.post.mockResolvedValue({ data: { ok: true } });
  open('/baja-lo-busco?u=abc');
  expect(api.post).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('alerts.unsubscribeConfirm'));
  expect(await screen.findByText('alerts.unsubscribeDone')).toBeInTheDocument();
  expect(api.post).toHaveBeenCalledWith('/public/price-watch-email/unsubscribe', { token: 'abc' });
});

test('sin código avisa de que el enlace no es válido', () => {
  open('/baja-lo-busco');
  expect(screen.getByText('alerts.unsubscribeInvalid')).toBeInTheDocument();
});
