import { createRoot } from 'react-dom/client';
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
void createCapacitorPlatform().then(async platform => {
  if (!platform) return;
  setReadingPlatform(platform);
  let credential: string | null = null;
  let callbackReceived = false;
  platform.onAuthCallback?.(value => { callbackReceived = true; credential = value; });
  const apiOrigin = import.meta.env.VITE_READING_API_ORIGIN;
  window.fetch = apiOrigin
    ? createReadingRemoteFetch(window.fetch.bind(window), location.href, apiOrigin, () => credential)
    : createReadingAuthFetch(window.fetch.bind(window), location.href, () => credential);
  try {
    const stored = await platform.loadCredential?.('mobile-reading-credential');
    if (!callbackReceived) credential = stored || null;
  } catch { /* Unavailable secure storage leaves the reader in guest mode. */ }
}).catch(() => { /* Native initialization failure must not prevent local reading. */ });
createRoot(document.getElementById('root')!).render(
  <ReadingTranslationProvider translations={translations}>
    <ReadingWorkspaceView/>
  </ReadingTranslationProvider>,
);
