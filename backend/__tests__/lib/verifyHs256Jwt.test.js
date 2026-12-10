const crypto = require('crypto');
const { verifyHs256Jwt, readJwtHeader, jwtSecretFromEnv } = require('../../lib/verifyHs256Jwt');

function signHs256(payload, secret) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

describe('verifyHs256Jwt', () => {
  const secret = 'test-jwt-secret';

  it('acepta un token firmado y rechaza uno caducado', () => {
    const ok = signHs256({ sub: 'u1', email: 'a@b.c', exp: Math.floor(Date.now() / 1000) + 60 }, secret);
    const verified = verifyHs256Jwt(ok, secret);
    expect(verified.error).toBeNull();
    expect(verified.claims.sub).toBe('u1');

    const expired = signHs256({ sub: 'u1', exp: Math.floor(Date.now() / 1000) - 10 }, secret);
    const out = verifyHs256Jwt(expired, secret);
    expect(out.error.expired).toBe(true);
  });

  it('rechaza firma inválida y alg none', () => {
    const token = signHs256({ sub: 'u1', exp: Math.floor(Date.now() / 1000) + 60 }, secret);
    expect(verifyHs256Jwt(token, 'otra').error.message).toBe('invalid signature');

    const none = `${Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')}.${Buffer.from(JSON.stringify({ sub: 'u1' })).toString('base64url')}.x`;
    expect(verifyHs256Jwt(none, secret).error.message).toBe('unsupported alg');
  });

  it('lee el header y el secreto del env', () => {
    const token = signHs256({ sub: 'u1' }, secret);
    expect(readJwtHeader(token).alg).toBe('HS256');
    expect(readJwtHeader('no-es-un-jwt')).toBeNull();
    expect(jwtSecretFromEnv({ SUPABASE_JWT_SECRET: ' abc ' })).toBe('abc');
    expect(jwtSecretFromEnv({})).toBe('');
  });
});
