import { invoke, isTauri } from '@tauri-apps/api/core';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { onOpenUrl } from '@tauri-apps/plugin-deep-link';
import { openUrl } from '@tauri-apps/plugin-opener';
import { open } from '@tauri-apps/plugin-dialog';
import { readFile, stat } from '@tauri-apps/plugin-fs';
import type { ReadingFileSource, ReadingPlatform } from '@libs/reading/platform';
import { readingConfig, readingFormat } from '../../../config/reading';
import { createNativeReadingLogin } from '@libs/reading/native-login';

export async function createTauriPlatform(): Promise<ReadingPlatform | null> {
  if (!isTauri()) return null;
  const login = createNativeReadingLogin({
    open: url => openUrl(url),
    save: value => invoke('save_reading_credential', { key: 'mobile-reading-credential', value }),
    fetch: (...args) => fetch(...args),
  });
  await onOpenUrl(urls => {
    for (const url of urls) void login.receive(url).catch(() => {});
  });
  const listeners = new Set<(file: ReadingFileSource) => void>();
  async function readSelectedFile(path: string): Promise<ReadingFileSource> {
    const name = path.split(/[\\/]/).pop() || '';
    if (!readingFormat(name)) throw new Error('unsupported_format');
    const info = await stat(path);
    if (!info.isFile || info.size > readingConfig.maxFileBytes) throw new Error('invalid_file');
    const data = await readFile(path);
    if (data.byteLength > readingConfig.maxFileBytes) throw new Error('file_too_large');
    return { name, type: 'application/octet-stream', size: data.byteLength, bytes: new Blob([Uint8Array.from(data)]) };
  }
  let pendingDrop = Promise.resolve();
  await getCurrentWebview().onDragDropEvent(event => {
    if (event.payload.type !== 'drop') return;
    const recipients = [...listeners];
    for (const path of event.payload.paths) {
      pendingDrop = pendingDrop.then(async () => {
        if (!recipients.some(listener => listeners.has(listener))) return;
        const file = await readSelectedFile(path);
        for (const listener of recipients) if (listeners.has(listener)) listener(file);
      }).catch(() => { /* Rejected files must not prevent other dropped files. */ });
    }
  });
  return {
    openExternalLogin: login.openExternalLogin,
    onAuthCallback: login.onAuthCallback,
    cancelLogin: login.cancelLogin,
    saveCredential: (key, value) => invoke('save_reading_credential', { key, value }),
    loadCredential: key => invoke<string | null>('load_reading_credential', { key }),
    removeCredential: key => invoke('remove_reading_credential', { key }),
    async openFile() {
      const path = await open({ directory: false, multiple: false, filters: [{ name: 'PDF, EPUB, Markdown, TXT, DOCX', extensions: ['pdf', 'epub', 'md', 'markdown', 'txt', 'docx'] }] });
      if (!path) return null;
      return readSelectedFile(path);
    },
    onSharedFile(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
