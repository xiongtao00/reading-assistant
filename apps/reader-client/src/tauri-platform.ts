import { invoke, isTauri } from '@tauri-apps/api/core';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { onOpenUrl } from '@tauri-apps/plugin-deep-link';
import { openUrl } from '@tauri-apps/plugin-opener';
import { Menu } from '@tauri-apps/api/menu';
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
  const commandListeners = new Set<(command: 'open' | 'openWeb' | 'zoomIn' | 'zoomOut' | 'zoomReset') => void>();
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
    async configureMenu(labels) {
      const action = (command: 'open' | 'openWeb' | 'zoomIn' | 'zoomOut' | 'zoomReset') => () => {
        for (const listener of commandListeners) listener(command);
      };
      const menu = await Menu.new({ items: [
        { text: labels.app, items: [{ item: { About: { name: labels.app, version: '0.1.0' } } }, { item: 'Separator' }, { item: 'Services' }, { item: 'Hide' }, { item: 'HideOthers' }, { item: 'ShowAll' }, { item: 'Separator' }, { item: 'Quit' }] },
        { text: labels.file, items: [
          { id: 'reading-open', text: labels.open, accelerator: 'CmdOrCtrl+O', action: action('open') },
          { id: 'reading-web', text: labels.openWeb, accelerator: 'CmdOrCtrl+Shift+O', action: action('openWeb') },
        ] },
        { text: labels.edit, items: [{ item: 'Undo' }, { item: 'Redo' }, { item: 'Separator' }, { item: 'Cut' }, { item: 'Copy' }, { item: 'Paste' }, { item: 'SelectAll' }] },
        { text: labels.view, items: [
          { id: 'reading-zoom-in', text: labels.zoomIn, action: action('zoomIn') },
          { id: 'reading-zoom-out', text: labels.zoomOut, action: action('zoomOut') },
          { id: 'reading-zoom-reset', text: labels.zoomReset, action: action('zoomReset') },
          { item: 'Fullscreen' },
        ] },
        { text: labels.window, items: [{ item: 'Minimize' }, { item: 'Maximize' }, { item: 'CloseWindow' }] },
      ] });
      await menu.setAsAppMenu();
    },
    onCommand(listener) { commandListeners.add(listener); return () => { commandListeners.delete(listener); }; },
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
