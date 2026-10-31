/** Match the trusted API origin before attaching native credentials. */
export function isReadingAuthRequest(rawUrl: string, baseUrl: string): boolean {
  try {
    const base = new URL(baseUrl);
    const url = new URL(rawUrl, base);
    return url.origin === base.origin && url.protocol === base.protocol && url.host === base.host && !url.username && !url.password && url.pathname.startsWith('/api/reading/');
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
    headers.set('X-Reading-Protocol', '1');
    return fetcher(input, { ...init, headers, redirect: 'error' });
  };
}

export function readingApiOrigin(value: string): string {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error('invalid_reading_api_origin');
  return url.origin;
}

export function createReadingRemoteFetch(fetcher: typeof fetch, clientUrl: string, apiOrigin: string, credential: () => string | null): typeof fetch {
  const trustedOrigin = readingApiOrigin(apiOrigin);
  const authorized = createReadingAuthFetch(fetcher, trustedOrigin, credential);
  return (input, init = {}) => {
    const raw = typeof input === 'string' ? input : input instanceof Request ? input.url : input.toString();
    if (!isReadingAuthRequest(raw, clientUrl)) return authorized(input, init);
    const source = new URL(raw, clientUrl);
    const target = new URL(`${source.pathname}${source.search}`, trustedOrigin);
    const redirected = input instanceof Request ? new Request(target, input) : target;
    return authorized(redirected, { ...init, credentials: 'omit', redirect: 'error' });
  };
}
