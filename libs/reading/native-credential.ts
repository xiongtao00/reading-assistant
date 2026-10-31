export type NativeReadingCredentials = { version: 1; credential: string; refreshCredential: string; accountId: string };
export const nativeReadingSessionReady = 'reading-native-session-ready';

export function parseNativeReadingCredentials(raw: string | null): NativeReadingCredentials | null {
  if (!raw || raw.length > 4096) return null;
  try {
    const value = JSON.parse(raw) as NativeReadingCredentials;
    return value?.version === 1 && typeof value.credential === 'string' && !!value.credential && value.credential.length <= 3072 && typeof value.refreshCredential === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value.refreshCredential) && typeof value.accountId === 'string' && !!value.accountId && value.accountId.length <= 256 ? value : null;
  } catch { return null; }
}

export async function refreshNativeReadingCredentials(fetcher: typeof fetch, current: NativeReadingCredentials): Promise<NativeReadingCredentials> {
  const response = await fetcher('/api/reading/account/refresh', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshCredential: current.refreshCredential }),
    credentials: 'omit', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw Object.assign(new Error('native_refresh_failed'), { status: response.status });
  const data = await response.json() as { accountId?: string; credential?: string };
  if (data.accountId !== current.accountId || typeof data.credential !== 'string' || !data.credential || data.credential.length > 3072) throw new Error('native_refresh_mismatch');
  return { ...current, credential: data.credential };
}
