export function isReadingNativeOrigin(origin: string | null, configured = process.env.READING_NATIVE_ORIGINS || ''): boolean {
  if (!origin || origin === 'null' || origin === '*') return false;
  return configured.split(',').map(value => value.trim()).filter(Boolean).includes(origin);
}

export function readingNativeCors(request: Request, configured?: string): { allowed: boolean; headers: Headers } {
  const origin = request.headers.get('origin');
  const headers = new Headers({ Vary: 'Origin' });
  if (!isReadingNativeOrigin(origin, configured)) return { allowed: false, headers };
  const method = request.headers.get('access-control-request-method') || request.method;
  if (!['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'].includes(method)) return { allowed: false, headers };
  const requested = (request.headers.get('access-control-request-headers') || '').split(',').map(value => value.trim().toLowerCase()).filter(Boolean);
  const allowedHeaders = ['authorization', 'content-type', 'x-file-name', 'x-reading-guest-only', 'x-reading-protocol'];
  if (requested.some(value => !allowedHeaders.includes(value))) return { allowed: false, headers };
  headers.set('Access-Control-Allow-Origin', origin!);
  headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  headers.set('Access-Control-Allow-Headers', allowedHeaders.join(', '));
  return { allowed: true, headers };
}
