export type NativeReadingIdentity = { version: 1; accountId: string; credential: string; apiOrigin: string };

export function parseNativeReadingIdentity(raw: string | null, credential: string, apiOrigin: string): NativeReadingIdentity | null {
  if (!raw || raw.length > 10000) return null;
  try {
    const value = JSON.parse(raw) as NativeReadingIdentity;
    return value.version === 1 && typeof value.accountId === 'string' && value.accountId.length > 0 && value.accountId.length <= 256 && value.credential === credential && value.apiOrigin === apiOrigin ? value : null;
  } catch { return null; }
}

/** Offline identity is a previously verified local binding, never a decoded JWT. */
export async function resolveNativeReadingAccount(fetcher: typeof fetch, offline: NativeReadingIdentity | null) {
  let response: Response;
  try {
    response = await fetcher('/api/reading/account', { cache: 'no-store', signal: AbortSignal.timeout(15000) });
  } catch (error) {
    if (offline) return { accountId: offline.accountId, offline: true };
    throw error;
  }
  if (!response.ok) throw new Error('account_unavailable');
  const data = await response.json() as { accountId?: string };
  if (typeof data.accountId !== 'string' || !data.accountId || data.accountId.length > 256) throw new Error('invalid_account');
  return { accountId: data.accountId, offline: false };
}
