import { Capacitor, registerPlugin } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Share } from '@capacitor/share';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { shareNativeReadingFile } from '@libs/reading/native-share';
import { FilePicker } from '@capawesome/capacitor-file-picker';
import type { ReadingFileSource, ReadingPlatform } from '@libs/reading/platform';
import { parseReadingAuthCallback } from '@libs/reading/auth-callback';

const SecureCredentials = registerPlugin<{ save(options: { key: string; value: string }): Promise<void>; load(options: { key: string }): Promise<{ value?: string }>; remove(options: { key: string }): Promise<void>; readSharedFile(options: { url: string }): Promise<{ data: string }> }>('ReadingSecureCredentials');

/** Native adapter. Bearer credentials are intentionally not persisted here. */
export async function createCapacitorPlatform(): Promise<ReadingPlatform | null> {
  if (!Capacitor.isNativePlatform()) return null;
  let pendingState: string | null = null;
  const authListeners = new Set<(credential: string) => void>();
  const sharedLinkListeners = new Set<(url: string) => void>();
  const sharedFileListeners = new Set<(file: ReadingFileSource) => void>();
  const handleAuthCallback = (event: Event) => {
    const detail = (event as CustomEvent<{ url?: string }>).detail;
    if (!detail?.url) return;
    const result = parseReadingAuthCallback(detail.url, pendingState);
    if (result) {
      pendingState = null;
      void SecureCredentials.save({ key: 'mobile-reading-credential', value: result.credential });
      for (const listener of authListeners) listener(result.credential);
      return;
    }
    try {
      const shared = new URL(detail.url);
      const sharedFile = shared.searchParams.get('file');
      if (shared.protocol === 'readingassistant:' && shared.hostname === 'share' && shared.pathname === '/' && sharedFile?.startsWith('file://')) {
        void (async () => {
          try {
            const result = await SecureCredentials.readSharedFile({ url: sharedFile });
            const binary = atob(result.data);
            const blob = new Blob([Uint8Array.from(binary, character => character.charCodeAt(0))]);
            if (blob.size > 50 * 1024 * 1024) return;
            const name = shared.searchParams.get('name') || 'shared-file';
            const type = shared.searchParams.get('type') || blob.type || 'application/octet-stream';
            const file = { name, type, size: blob.size, bytes: blob };
            for (const listener of sharedFileListeners) listener(file);
          } catch { /* Ignore inaccessible or malformed shared files. */ }
        })();
        return;
      }
      if (shared.protocol === 'https:' || shared.protocol === 'http:') for (const listener of sharedLinkListeners) listener(shared.href);
    } catch { /* Ignore non-URL deep links. */ }
  };
  // Capacitor's App plugin is the native source of deep-link events. Keep the
  // DOM event fallback for hosts that bridge the same event themselves.
  await App.addListener('appUrlOpen', ({ url }) => handleAuthCallback(new CustomEvent('appUrlOpen', { detail: { url } })));
  window.addEventListener('appUrlOpen', handleAuthCallback);
  return {
    async openFile() {
      const result = await FilePicker.pickFiles({ limit: 1, readData: true, types: ['application/pdf', 'application/epub+zip', 'text/plain', 'text/markdown', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'] });
      const picked = result.files[0];
      if (!picked) return null;
      let blob: Blob;
      if (picked.blob) blob = picked.blob;
      else if (picked.data) {
        const binary = atob(picked.data.includes(',') ? picked.data.split(',', 2)[1] : picked.data);
        blob = new Blob([Uint8Array.from(binary, character => character.charCodeAt(0))], { type: picked.mimeType || 'application/octet-stream' });
      } else if (picked.path) {
        const response = await fetch(Capacitor.convertFileSrc(picked.path));
        if (!response.ok) throw new Error('file_read_failed');
        blob = await response.blob();
      } else throw new Error('file_read_failed');
      return { name: picked.name, type: picked.mimeType, size: picked.size, bytes: blob };
    },
    async shareFile(file: ReadingFileSource) {
      await shareNativeReadingFile(file, {
        async write(path, data) {
          return (await Filesystem.writeFile({ path, data, directory: Directory.Cache, recursive: true })).uri;
        },
        async remove(path) { await Filesystem.deleteFile({ path, directory: Directory.Cache }); },
      }, uri => Share.share({ title: file.name, files: [uri], dialogTitle: file.name }));
    },
    async openExternalLogin(returnUrl: string) {
      const url = new URL(returnUrl);
      if (url.protocol !== 'https:' && url.protocol !== 'readingassistant:') throw new Error('invalid_login_callback');
      pendingState = url.searchParams.get('state');
      if (!pendingState) throw new Error('missing_login_state');
      await Browser.open({ url: url.href, presentationStyle: 'popover' });
    },
    onAuthCallback(listener) {
      authListeners.add(listener);
      return () => authListeners.delete(listener);
    },
    onSharedLink(listener) {
      sharedLinkListeners.add(listener);
      return () => sharedLinkListeners.delete(listener);
    },
    onSharedFile(listener) {
      sharedFileListeners.add(listener);
      return () => sharedFileListeners.delete(listener);
    },
    async saveCredential(key: string, value: string) { await SecureCredentials.save({ key, value }); },
    async loadCredential(key: string) { return (await SecureCredentials.load({ key })).value || null; },
    async removeCredential(key: string) { await SecureCredentials.remove({ key }); },
  };
}
