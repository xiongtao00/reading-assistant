/** Match the trusted API origin before attaching native credentials. */
export function isReadingAuthRequest(rawUrl: string, baseUrl: string): boolean {
  try {
    const base = new URL(baseUrl);
    const url = new URL(rawUrl, base);
    return url.origin === base.origin && !url.username && !url.password && url.pathname.startsWith('/api/reading/');
  } catch {
    return false;
  }
}
