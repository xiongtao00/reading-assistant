import { createRoot } from 'react-dom/client';
import { useEffect, useRef, useState } from 'react';
import type { ReadingPlatform } from '@libs/reading/platform';
import { ReadingWorkspaceView } from '@libs/reading-ui/workspace-view';
import { ReadingTranslationProvider } from '@libs/reading-ui/translation';
import { en } from '../../../libs/i18n/locales/en';
import { zhCN } from '../../../libs/i18n/locales/zh-CN';
import '../../../libs/reading-ui/styles.css';
import 'katex/dist/katex.min.css';
import './styles.css';
import { setReadingPlatform } from '@libs/reading/platform';
import { createCapacitorPlatform } from './capacitor-platform';
import { createTauriPlatform } from './tauri-platform';
import { createReadingAuthFetch, createReadingRemoteFetch } from '@libs/reading/auth-request';
import { parseNativeReadingIdentity, resolveNativeReadingAccount } from '@libs/reading/native-account';
import { nativeReadingSessionReady, parseNativeReadingCredentials, refreshNativeReadingCredentials, type NativeReadingCredentials } from '@libs/reading/native-credential';

const translations = navigator.language.toLowerCase().startsWith('zh') ? zhCN : en;
if (import.meta.env.PROD && 'serviceWorker' in navigator && ['http:', 'https:'].includes(location.protocol)) {
  void navigator.serviceWorker.register('/offline.js').catch(() => {});
}
document.documentElement.lang = translations === zhCN ? 'zh-CN' : 'en';
function ReaderApplication() {
  const [accountId, setAccountId] = useState<string>();
  const [sessionPending, setSessionPending] = useState(true);
  const [native, setNative] = useState<ReadingPlatform | null>(null);
  const [authError, setAuthError] = useState(false);
  const credential = useRef<string | null>(null);
  const credentials = useRef<NativeReadingCredentials | null>(null);
  const generation = useRef(0);
  const secureWrites = useRef(Promise.resolve());
  const apiOrigin = import.meta.env.VITE_READING_API_ORIGIN;

  useEffect(() => {
    let disposed = false;
    let unsubscribe: (() => void) | undefined;
    let securePlatform: ReadingPlatform | null = null;
    let verifiedAccountId: string | undefined;
    let renewing = false;
    const saveSecure = (key: string, value: string, current: number) => {
      secureWrites.current = secureWrites.current.catch(() => {}).then(async () => {
        if (!disposed && current === generation.current) await securePlatform?.saveCredential?.(key, value);
      });
      return secureWrites.current;
    };
    const previousFetch = window.fetch;
    const checkAccount = async (value: string | null) => {
      const current = ++generation.current;
      verifiedAccountId = undefined;
      const bundle = parseNativeReadingCredentials(value);
      credentials.current = bundle;
      credential.current = bundle?.credential || value;
      setAccountId(undefined);
      setSessionPending(true);
      try {
        if (!value) return;
        if (value.startsWith('{') && !bundle) throw new Error('invalid_credential');
        const origin = apiOrigin || location.origin;
        const raw = await securePlatform?.loadCredential?.('mobile-reading-identity') || null;
        const offline = parseNativeReadingIdentity(raw, credential.current!, origin);
        if (bundle) {
          try {
            const refreshed = await refreshNativeReadingCredentials(window.fetch, bundle);
            if (disposed || current !== generation.current) return;
            await saveSecure('mobile-reading-credential', JSON.stringify(refreshed), current);
            if (disposed || current !== generation.current) return;
            credentials.current = refreshed; credential.current = refreshed.credential;
          } catch (error) {
            if (error instanceof Error && ('status' in error || error.message === 'native_refresh_mismatch')) throw error;
          }
        }
        if (disposed || current !== generation.current) return;
        const data = await resolveNativeReadingAccount(window.fetch, offline);
        if (bundle && data.accountId !== bundle.accountId) throw new Error('native_refresh_mismatch');
        if (!disposed && current === generation.current) {
          if (!data.offline) await saveSecure('mobile-reading-identity', JSON.stringify({ version: 1, accountId: data.accountId, credential: credential.current, apiOrigin: origin }), current);
          if (!disposed && current === generation.current) { verifiedAccountId = data.accountId; setAccountId(data.accountId); setAuthError(false); }
        }
      } catch {
        if (!disposed && current === generation.current) { credential.current = null; verifiedAccountId = undefined; setAuthError(true); }
      } finally {
        if (!disposed && current === generation.current) setSessionPending(false);
      }
    };
    const renew = async () => {
      const previous = credential.current;
      if (disposed || renewing || !previous || !verifiedAccountId) return;
      const current = generation.current;
      renewing = true;
      try {
        let updated: NativeReadingCredentials | null = null;
        let next: string;
        if (credentials.current) {
          updated = await refreshNativeReadingCredentials(window.fetch, credentials.current);
          next = updated.credential;
        } else {
          const response = await window.fetch('/api/reading/account/refresh', { method: 'POST', signal: AbortSignal.timeout(15000) });
          if (!response.ok) throw Object.assign(new Error('native_refresh_failed'), { status: response.status });
          const data = await response.json() as { credential?: string; accountId?: string };
          if (data.accountId !== verifiedAccountId || typeof data.credential !== 'string' || !data.credential || data.credential.length > 3072) throw new Error('native_refresh_mismatch');
          next = data.credential;
        }
        if (disposed || current !== generation.current || credential.current !== previous) return;
        await saveSecure('mobile-reading-credential', updated ? JSON.stringify(updated) : next, current);
        if (disposed || current !== generation.current || credential.current !== previous) return;
        await saveSecure('mobile-reading-identity', JSON.stringify({ version: 1, accountId: verifiedAccountId, credential: next, apiOrigin: apiOrigin || location.origin }), current);
        if (!disposed && current === generation.current && credential.current === previous) {
          credentials.current = updated; credential.current = next;
          window.dispatchEvent(new Event(nativeReadingSessionReady));
        }
      } catch (error) {
        if (!disposed && current === generation.current && credential.current === previous && error instanceof Error && ('status' in error && (error.status === 401 || error.status === 403) || error.message === 'native_refresh_mismatch')) {
          credential.current = null; setAccountId(undefined); setAuthError(true);
        }
        // Network loss preserves local reading; retry on reconnect or activation.
      }
      finally { renewing = false; }
    };
    const reconnect = () => { void renew(); };
    const timer = window.setInterval(reconnect, 120000);
    const visible = () => { if (document.visibilityState === 'visible') reconnect(); };
    window.addEventListener('online', reconnect);
    window.addEventListener('focus', reconnect); document.addEventListener('visibilitychange', visible);
    void createCapacitorPlatform().then(platform => platform || createTauriPlatform()).then(async platform => {
      if (disposed || !platform) { if (!disposed) setSessionPending(false); return; }
      setReadingPlatform(platform);
      securePlatform = platform;
      setNative(platform);
      void platform.configureMenu?.({ ...translations.readingRecord.nativeMenu, app: 'Reading Assistant', open: translations.readingRecord.addFiles, openWeb: translations.readingRecord.openWeb }).catch(() => {});
      window.fetch = apiOrigin
        ? createReadingRemoteFetch(previousFetch.bind(window), location.href, apiOrigin, () => credential.current)
        : createReadingAuthFetch(previousFetch.bind(window), location.href, () => credential.current);
      let callbackReceived = false;
      unsubscribe = platform.onAuthCallback?.(value => { callbackReceived = true; void checkAccount(value); });
      try {
        const stored = await platform.loadCredential?.('mobile-reading-credential');
        if (!disposed && !callbackReceived) await checkAccount(stored || null);
      } catch { if (!disposed) setSessionPending(false); }
    }).catch(() => { if (!disposed) { setSessionPending(false); setAuthError(true); } });
    return () => { disposed = true; generation.current++; unsubscribe?.(); window.clearInterval(timer); window.removeEventListener('online', reconnect); window.removeEventListener('focus', reconnect); document.removeEventListener('visibilitychange', visible); credential.current = null; credentials.current = null; window.fetch = previousFetch; };
  }, [apiOrigin]);

  async function login() {
    if (!native?.openExternalLogin || !apiOrigin) return;
    setAuthError(false);
    try {
      const url = new URL('/api/mobile/auth/start', apiOrigin);
      url.searchParams.set('state', crypto.randomUUID().replaceAll('-', ''));
      await native.openExternalLogin(url.href);
    } catch { setAuthError(true); }
  }
  async function logout() {
    generation.current++;
    // Start the request while the credential is still attached; local logout
    // must proceed even if the device cannot reach the revocation endpoint.
    const revoke = window.fetch('/api/reading/account/logout', { method: 'POST', ...(credentials.current ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshCredential: credentials.current.refreshCredential }) } : {}), signal: AbortSignal.timeout(15000) }).catch(() => {});
    credential.current = null; credentials.current = null;
    setAccountId(undefined);
    setSessionPending(false);
    try {
      await native?.cancelLogin?.();
      await secureWrites.current.catch(() => {});
      await native?.removeCredential?.('mobile-reading-credential');
      await native?.removeCredential?.('mobile-reading-identity');
    }
    catch { setAuthError(true); }
    void revoke;
  }
  return <>
    {native?.openExternalLogin && apiOrigin && <div className="native-account-bar">
      <button type="button" disabled={sessionPending} onClick={() => { void (accountId ? logout() : login()); }}>
        {sessionPending ? translations.common.loading : accountId ? translations.common.logout : translations.common.login}
      </button>
      {authError && <span role="alert">{translations.common.unexpectedError}</span>}
    </div>}
    <ReadingWorkspaceView accountId={accountId} sessionPending={sessionPending}/>
  </>;
}
createRoot(document.getElementById('root')!).render(
  <ReadingTranslationProvider translations={translations}>
    <ReaderApplication/>
  </ReadingTranslationProvider>,
);
