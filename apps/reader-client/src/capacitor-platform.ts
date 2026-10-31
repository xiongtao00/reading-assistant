import { Capacitor, registerPlugin } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import { Share } from '@capacitor/share';
import { FilePicker } from '@capawesome/capacitor-file-picker';
import type { ReadingFileSource, ReadingPlatform } from '@libs/reading/platform';

const SecureCredentials = registerPlugin<{ save(options: { key: string; value: string }): Promise<void>; load(options: { key: string }): Promise<{ value?: string }>; remove(options: { key: string }): Promise<void> }>('ReadingSecureCredentials');

/** Native adapter. Bearer credentials are intentionally not persisted here. */
export async function createCapacitorPlatform(): Promise<ReadingPlatform | null> {
  if (!Capacitor.isNativePlatform()) return null;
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
      const url = URL.createObjectURL(file.bytes);
      try { await Share.share({ title: file.name, url, dialogTitle: file.name }); }
      finally { URL.revokeObjectURL(url); }
    },
    async openExternalLogin(returnUrl: string) {
      const url = new URL(returnUrl);
      if (url.protocol !== 'https:' && url.protocol !== 'readingassistant:') throw new Error('invalid_login_callback');
      await Browser.open({ url: url.href, presentationStyle: 'popover' });
    },
    async saveCredential(key: string, value: string) { await SecureCredentials.save({ key, value }); },
    async loadCredential(key: string) { return (await SecureCredentials.load({ key })).value || null; },
    async removeCredential(key: string) { await SecureCredentials.remove({ key }); },
  };
}
