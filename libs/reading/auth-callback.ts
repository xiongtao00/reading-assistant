export type AuthCallbackResult = { credential: string; state: string } | null;

/** Validate the native callback before any credential reaches a platform store. */
export function parseReadingAuthCallback(rawUrl: string, expectedState: string | null): AuthCallbackResult {
  if (!expectedState) return null;
  let url: URL;
  try { url = new URL(rawUrl); } catch { return null; }
  if (url.protocol !== 'readingassistant:' || url.hostname !== 'auth' || url.pathname !== '/callback') return null;
  const state = url.searchParams.get('state');
  const credential = url.searchParams.get('credential');
  if (!state || state !== expectedState || !credential || credential.length > 4096) return null;
  return { credential, state };
}
