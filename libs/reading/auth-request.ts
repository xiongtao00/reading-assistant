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

export function createReadingAuthFetch(fetcher: typeof fetch, baseUrl: string, credential: () => string | null): typeof fetch {
  return (input, init = {}) => {
    const token = credential();
    const url = typeof input === 'string' ? input : input instanceof Request ? input.url : input.toString();
    if (!token || !isReadingAuthRequest(url, baseUrl)) return fetcher(input, init);
    const headers = new Headers(init.headers || (input instanceof Request ? input.headers : undefined));
    if (!headers.has('Authorization')) headers.set('Authorization', `Bearer ${token}`);
    return fetcher(input, { ...init, headers, redirect: 'error' });
  };
}
