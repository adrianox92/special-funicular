const crypto = require('crypto');
const { userFromJwtClaims, resolveAuthUser, resetAuthUserCache } = require('../../lib/resolveAuthUser');

function signHs256(payload, secret) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

describe('userFromJwtClaims', () => {
  it('mapea sub y email', () => {
    expect(
      userFromJwtClaims({
        sub: 'user-1',
        email: 'a@b.c',
        role: 'authenticated',
        user_metadata: { name: 'Ada' },
        app_metadata: { provider: 'email' },
      }),
    ).toMatchObject({
      id: 'user-1',
      email: 'a@b.c',
      role: 'authenticated',
      user_metadata: { name: 'Ada' },
      app_metadata: { provider: 'email' },
    });
  });

  it('usa email de user_metadata si no viene en el claim', () => {
    expect(userFromJwtClaims({ sub: 'u', user_metadata: { email: 'x@y.z' } }).email).toBe('x@y.z');
  });

  it('devuelve null sin sub', () => {
    expect(userFromJwtClaims({ email: 'a@b.c' })).toBeNull();
    expect(userFromJwtClaims(null)).toBeNull();
  });
});

describe('resolveAuthUser', () => {
  afterEach(() => {
    resetAuthUserCache();
    delete process.env.SUPABASE_JWT_SECRET;
  });

  it('usa getClaims cuando verifica el JWT', async () => {
    const supabase = {
      auth: {
        getClaims: jest.fn().mockResolvedValue({
          data: { claims: { sub: 'user-1', email: 'a@b.c' } },
          error: null,
        }),
        getUser: jest.fn(),
      },
    };
    const out = await resolveAuthUser(supabase, 'jwt-token');
    expect(out.source).toBe('claims');
    expect(out.user).toMatchObject({ id: 'user-1', email: 'a@b.c' });
    expect(supabase.auth.getUser).not.toHaveBeenCalled();
  });

  it('cae a getUser si getClaims falla', async () => {
    const supabase = {
      auth: {
        getClaims: jest.fn().mockRejectedValue(new Error('jwks')),
        getUser: jest.fn().mockResolvedValue({
          data: { user: { id: 'user-2', email: 'z@z.z' } },
          error: null,
        }),
      },
    };
    const out = await resolveAuthUser(supabase, 'jwt-token');
    expect(out.source).toBe('getUser');
    expect(out.user.id).toBe('user-2');
  });

  it('cae a getUser si no hay getClaims', async () => {
    const supabase = {
      auth: {
        getUser: jest.fn().mockResolvedValue({
          data: { user: { id: 'user-3' } },
          error: null,
        }),
      },
    };
    const out = await resolveAuthUser(supabase, 'jwt-token');
    expect(out.source).toBe('getUser');
    expect(out.user.id).toBe('user-3');
  });

  it('no acepta token vacío', async () => {
    const out = await resolveAuthUser({ auth: {} }, '');
    expect(out.user).toBeNull();
  });

  it('verifica HS256 en local y no llama a Auth', async () => {
    process.env.SUPABASE_JWT_SECRET = 'local-secret';
    const token = signHs256({
      sub: 'user-local',
      email: 'local@x.y',
      role: 'authenticated',
      exp: Math.floor(Date.now() / 1000) + 120,
    }, 'local-secret');
    const supabase = {
      auth: {
        getClaims: jest.fn(),
        getUser: jest.fn(),
      },
    };
    const out = await resolveAuthUser(supabase, token);
    expect(out.source).toBe('local');
    expect(out.user).toMatchObject({ id: 'user-local', email: 'local@x.y' });
    expect(supabase.auth.getClaims).not.toHaveBeenCalled();
    expect(supabase.auth.getUser).not.toHaveBeenCalled();
  });

  it('rechaza un JWT local caducado sin ir a la red', async () => {
    process.env.SUPABASE_JWT_SECRET = 'local-secret';
    const token = signHs256({
      sub: 'user-local',
      exp: Math.floor(Date.now() / 1000) - 5,
    }, 'local-secret');
    const supabase = {
      auth: { getClaims: jest.fn(), getUser: jest.fn() },
    };
    const out = await resolveAuthUser(supabase, token);
    expect(out.user).toBeNull();
    expect(out.source).toBe('local');
    expect(supabase.auth.getUser).not.toHaveBeenCalled();
  });

  it('reutiliza el resultado en caché unos 60s', async () => {
    const supabase = {
      auth: {
        getClaims: jest.fn().mockResolvedValue({
          data: { claims: { sub: 'user-1', email: 'a@b.c', exp: Math.floor(Date.now() / 1000) + 600 } },
          error: null,
        }),
        getUser: jest.fn(),
      },
    };
    const first = await resolveAuthUser(supabase, 'jwt-token-cache');
    const second = await resolveAuthUser(supabase, 'jwt-token-cache');
    expect(first.source).toBe('claims');
    expect(second.source).toBe('cache');
    expect(second.user.id).toBe('user-1');
    expect(supabase.auth.getClaims).toHaveBeenCalledTimes(1);
  });
});
