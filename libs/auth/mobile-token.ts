import { createHmac, timingSafeEqual } from 'node:crypto';

const lifetimeSeconds = 5 * 60;
function secret() {
  const value = process.env.BETTER_AUTH_SECRET || process.env.AUTH_SECRET;
  if (!value) throw new Error('missing_auth_secret');
  return value;
}
function encode(value: string) { return Buffer.from(value).toString('base64url'); }
function sign(body: string) { return createHmac('sha256', secret()).update(body).digest('base64url'); }

export function createMobileCredential(userId: string, now = Math.floor(Date.now() / 1000)) {
  const body = encode(JSON.stringify({ sub: userId, exp: now + lifetimeSeconds, iat: now, aud: 'reading-client' }));
  return `${body}.${sign(body)}`;
}

export function verifyMobileCredential(value: string, now = Math.floor(Date.now() / 1000)) {
  const [body, signature] = value.split('.');
  if (!body || !signature || signature.length !== 43) return null;
  const expected = sign(body);
  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as { sub?: string; exp?: number; aud?: string };
    return payload.aud === 'reading-client' && typeof payload.sub === 'string' && !!payload.sub && typeof payload.exp === 'number' && payload.exp >= now ? { userId: payload.sub, expiresAt: payload.exp } : null;
  } catch { return null; }
}
