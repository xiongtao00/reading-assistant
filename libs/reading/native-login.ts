import { parseReadingAuthCallback } from './auth-callback';
import { parseNativeReadingCredentials } from './native-credential';

/** System-browser PKCE login shared by native hosts. */
export function createNativeReadingLogin(dependencies: {
  open(url: string): Promise<unknown>;
  save(credential: string): Promise<void>;
  fetch: typeof fetch;
}) {
  let generation = 0;
  let saving = Promise.resolve();
  let pending: { state: string; verifier: string; endpoint: string; generation: number } | undefined;
  const listeners = new Set<(credential: string) => void>();
  return {
    async openExternalLogin(raw: string) {
      const url = new URL(raw);
      const state = url.searchParams.get('state');
      if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/api/mobile/auth/start' || !state || url.hash) throw new Error('invalid_login_callback');
      const current = ++generation;
      pending = undefined;
      const random = crypto.getRandomValues(new Uint8Array(32));
      const verifier = Array.from(random, byte => byte.toString(16).padStart(2, '0')).join('');
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
      const challenge = btoa(String.fromCharCode(...digest)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
      if (current !== generation) return;
      url.searchParams.set('code_challenge', challenge);
      url.searchParams.set('returnUrl', 'readingassistant://auth/callback');
      pending = { state, verifier, endpoint: new URL('/api/mobile/auth/exchange', url).href, generation: current };
      try { await dependencies.open(url.href); }
      catch (error) { if (current === generation) pending = undefined; throw error; }
    },
    async receive(raw: string) {
      const exchange = pending;
      const result = parseReadingAuthCallback(raw, exchange?.state || null);
      if (!result || !exchange) return false;
      pending = undefined;
      const response = await dependencies.fetch(exchange.endpoint, {
        method: 'POST', credentials: 'omit', redirect: 'error',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: result.code, verifier: exchange.verifier }),
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) throw new Error('exchange_failed');
      const data = await response.json() as { credential?: string; refreshCredential?: string; accountId?: string };
      if (typeof data.credential !== 'string' || !data.credential || data.credential.length > 4096) throw new Error('invalid_credential');
      let saved = data.credential;
      if (data.refreshCredential !== undefined) {
        const bundle = parseNativeReadingCredentials(JSON.stringify({ version: 1, credential: data.credential, refreshCredential: data.refreshCredential, accountId: data.accountId }));
        if (!bundle) throw new Error('invalid_credential');
        saved = JSON.stringify(bundle);
      }
      if (exchange.generation !== generation) return false;
      saving = saving.catch(() => {}).then(async () => {
        if (exchange.generation === generation) await dependencies.save(saved);
      });
      await saving;
      if (exchange.generation !== generation) return false;
      for (const listener of listeners) listener(saved);
      return true;
    },
    onAuthCallback(listener: (credential: string) => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    async cancelLogin() {
      generation++;
      pending = undefined;
      await saving.catch(() => {});
    },
  };
}
