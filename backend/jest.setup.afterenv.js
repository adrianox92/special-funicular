'use strict';

const { resetAuthUserCache } = require('./lib/resolveAuthUser');
const { resetBellUnreadCaches } = require('./lib/bellUnread');

afterEach(() => {
  resetAuthUserCache();
  resetBellUnreadCaches();
  delete process.env.SUPABASE_JWT_SECRET;
  delete process.env.JWT_SECRET;
});
