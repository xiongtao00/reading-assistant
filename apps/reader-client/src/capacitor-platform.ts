import { Capacitor } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import { Share } from '@capacitor/share';
import type { ReadingFileSource, ReadingPlatform } from '@libs/reading/platform';

/** Native adapter. Bearer credentials are intentionally not persisted here. */
export async function createCapacitorPlatform(): Promise<ReadingPlatform | null> {
  if (!Capacitor.isNativePlatform()) return null;
  return {
    async openFile() { return null; },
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
  };
}
