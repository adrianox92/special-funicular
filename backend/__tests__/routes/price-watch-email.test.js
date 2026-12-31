jest.mock('../../lib/supabaseClients', () => ({ getServiceClient: jest.fn(), getAnonClient: jest.fn() }));

const express = require('express');
const request = require('supertest');
const { getServiceClient } = require('../../lib/supabaseClients');
const { encodeNoticeToken } = require('../../lib/noticeToken');

const NOTICE = '00000000-0000-4000-8000-000000000001';
const URL = '/unsubscribe';

function setup(notice) {
  const updateUserById = jest.fn(async () => ({ error: null }));
  getServiceClient.mockReturnValue({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: notice, error: null }) }) }) }),
    auth: { admin: { updateUserById } },
  });
  const app = express();
  app.use(express.json());
  app.use(require('../../routes/priceWatchEmail'));
  return { app, updateUserById };
}

test('da de baja solo la preferencia de este email', async () => {
  const { app, updateUserById } = setup({ user_id: 'u1' });
  const res = await request(app).post(URL).send({ token: encodeNoticeToken(NOTICE) });
  expect(res.status).toBe(200);
  expect(updateUserById).toHaveBeenCalledWith('u1', { user_metadata: { price_watch_email_enabled: false } });
});

test('rechaza un enlace no válido o desconocido', async () => {
  const { app, updateUserById } = setup(null);
  expect((await request(app).post(URL).send({ token: 'x' })).status).toBe(400);
  expect((await request(app).post(URL).send({ token: encodeNoticeToken(NOTICE) })).status).toBe(404);
  expect(updateUserById).not.toHaveBeenCalled();
});
