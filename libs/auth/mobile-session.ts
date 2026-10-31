import { verifyMobileCredential } from './mobile-token';

type SessionRecord = { userId: string; expiresAt: Date };

export async function resolveMobileSession(
  credential: string,
  lookup: (sessionId: string) => Promise<SessionRecord | null>,
  now = Date.now(),
) {
  const claims = verifyMobileCredential(credential, Math.floor(now / 1000));
  if (!claims) return null;
  const session = await lookup(claims.sessionId);
  if (!session || session.userId !== claims.userId || session.expiresAt.getTime() <= now) return null;
  return claims;
}
