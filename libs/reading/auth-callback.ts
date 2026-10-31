export type AuthCallbackResult = { code: string; state: string } | null;

/** Validate the native callback before any code reaches a platform store. */
export function parseReadingAuthCallback(rawUrl: string, expectedState: string | null): AuthCallbackResult {
  if (!expectedState) return null;
  let url: URL;
  try { url = new URL(rawUrl); } catch { return null; }
  if (url.protocol !== 'readingassistant:' || url.hostname !== 'auth' || url.pathname !== '/callback' || url.username || url.password || url.port || url.hash) return null;
  if (url.searchParams.getAll('state').length !== 1 || url.searchParams.getAll('code').length !== 1) return null;
  const state = url.searchParams.get('state');
  const code = url.searchParams.get('code');
  if (!state || state !== expectedState || !code || !/^[A-Za-z0-9_-]{43}$/.test(code)) return null;
  return { code, state };
}
