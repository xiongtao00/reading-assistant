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
import { createReadingAuthFetch, createReadingRemoteFetch } from '@libs/reading/auth-request';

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
  const generation = useRef(0);
  const apiOrigin = import.meta.env.VITE_READING_API_ORIGIN;

  useEffect(() => {
    let disposed = false;
    let unsubscribe: (() => void) | undefined;
    const previousFetch = window.fetch;
    const checkAccount = async (value: string | null) => {
      const current = ++generation.current;
      credential.current = value;
      setAccountId(undefined);
      setSessionPending(true);
      try {
        if (!value) return;
        const response = await window.fetch('/api/reading/account', { cache: 'no-store', signal: AbortSignal.timeout(15000) });
        if (!response.ok) throw new Error('account_unavailable');
        const data = await response.json() as { accountId?: string };
        if (!data.accountId || typeof data.accountId !== 'string') throw new Error('invalid_account');
        if (!disposed && current === generation.current) { setAccountId(data.accountId); setAuthError(false); }
      } catch {
        if (!disposed && current === generation.current) { credential.current = null; setAuthError(true); }
      } finally {
        if (!disposed && current === generation.current) setSessionPending(false);
      }
    };
    void createCapacitorPlatform().then(async platform => {
      if (disposed || !platform) { if (!disposed) setSessionPending(false); return; }
      setReadingPlatform(platform);
      setNative(platform);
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
    return () => { disposed = true; generation.current++; unsubscribe?.(); credential.current = null; window.fetch = previousFetch; };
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
    credential.current = null;
    setAccountId(undefined);
    setSessionPending(false);
    try { await native?.removeCredential?.('mobile-reading-credential'); }
    catch { setAuthError(true); }
  }
  return <>
    {native && apiOrigin && <div className="native-account-bar">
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
