import { Capacitor, registerPlugin } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Share } from '@capacitor/share';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { shareNativeReadingFile } from '@libs/reading/native-share';
import { FilePicker } from '@capawesome/capacitor-file-picker';
import type { ReadingFileSource, ReadingPlatform } from '@libs/reading/platform';
import { createNativeReadingLogin } from '@libs/reading/native-login';
import { parseReadingSharedFile, parseReadingSharedLink } from '@libs/reading/shared-input';
import { createNativeIncoming } from '@libs/reading/native-incoming';

const SecureCredentials = registerPlugin<{ save(options: { key: string; value: string }): Promise<void>; load(options: { key: string }): Promise<{ value?: string }>; remove(options: { key: string }): Promise<void>; readSharedFile(options: { url: string }): Promise<{ data: string }>; pendingSharedInputs(): Promise<{ items: Array<{ id: string; url: string }> }>; ackSharedInput(options: { id: string }): Promise<void> }>('ReadingSecureCredentials');

/** Native adapter. Bearer credentials are intentionally not persisted here. */
export async function createCapacitorPlatform(): Promise<ReadingPlatform | null> {
  if (!Capacitor.isNativePlatform()) return null;
  const login = createNativeReadingLogin({
    open: url => Browser.open({ url, presentationStyle: 'popover' }),
    save: value => SecureCredentials.save({ key: 'mobile-reading-credential', value }),
    fetch: (...args) => fetch(...args),
  });
  const sharedLinks = createNativeIncoming<string>();
  const sharedFiles = createNativeIncoming<ReadingFileSource>();
  let subscriptions = 0;
  let draining = false;
  const receive = async (url: string, fileRecipient = sharedFiles.capture(), linkRecipient = sharedLinks.capture()) => {
    const sharedFile = parseReadingSharedFile(url);
    if (sharedFile) {
      const result = await SecureCredentials.readSharedFile({ url: sharedFile.url });
      const binary = atob(result.data);
      const blob = new Blob([Uint8Array.from(binary, character => character.charCodeAt(0))]);
      if (blob.size > 50 * 1024 * 1024) throw new Error('file_too_large');
      fileRecipient({ name: sharedFile.name, type: 'application/octet-stream', size: blob.size, bytes: blob });
      return;
    }
    const sharedLink = parseReadingSharedLink(url);
    if (sharedLink) linkRecipient(sharedLink);
    else await login.receive(url);
  };
  const drainInbox = async () => {
    if (draining || subscriptions < 2) return;
    draining = true;
    const fileRecipient = sharedFiles.capture(), linkRecipient = sharedLinks.capture();
    try {
      const { items } = await SecureCredentials.pendingSharedInputs();
      for (const item of items) {
        await receive(item.url, fileRecipient, linkRecipient);
        await SecureCredentials.ackSharedInput({ id: item.id });
      }
    } catch { /* Retain unread input for the next activation. */ }
    finally { draining = false; }
  };
  const receiveUrl = (url: string) => {
    if (url === 'readingassistant://inbox/') void drainInbox();
    else void receive(url).catch(() => {});
  };
  await App.addListener('appUrlOpen', ({ url }) => receiveUrl(url));
  await App.addListener('appStateChange', ({ isActive }) => { if (isActive) void drainInbox(); });
  window.addEventListener('appUrlOpen', event => {
    const url = (event as CustomEvent<{ url?: string }>).detail?.url;
    if (url) receiveUrl(url);
  });
  const launch = await App.getLaunchUrl();
  if (launch?.url) receiveUrl(launch.url);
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
    openExternalLogin: login.openExternalLogin,
    onAuthCallback: login.onAuthCallback,
    cancelLogin: login.cancelLogin,
    onSharedLink(listener) {
      const stop = sharedLinks.subscribe(listener);
      subscriptions++;
      void drainInbox();
      return () => { stop(); subscriptions--; };
    },
    onSharedFile(listener) {
      const stop = sharedFiles.subscribe(listener);
      subscriptions++;
      void drainInbox();
      return () => { stop(); subscriptions--; };
    },
    async saveCredential(key: string, value: string) { await SecureCredentials.save({ key, value }); },
    async loadCredential(key: string) { return (await SecureCredentials.load({ key })).value || null; },
    async removeCredential(key: string) { await SecureCredentials.remove({ key }); },
  };
}
