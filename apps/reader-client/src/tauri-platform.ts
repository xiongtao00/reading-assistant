import { isTauri } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import { readFile, stat } from '@tauri-apps/plugin-fs';
import type { ReadingPlatform } from '@libs/reading/platform';
import { readingConfig, readingFormat } from '../../../config/reading';

export async function createTauriPlatform(): Promise<ReadingPlatform | null> {
  if (!isTauri()) return null;
  return {
    async openFile() {
      const path = await open({ directory: false, multiple: false, filters: [{ name: 'PDF, EPUB, Markdown, TXT, DOCX', extensions: ['pdf', 'epub', 'md', 'markdown', 'txt', 'docx'] }] });
      if (!path) return null;
      const name = path.split(/[\\/]/).pop() || '';
      if (!readingFormat(name)) throw new Error('unsupported_format');
      const info = await stat(path);
      if (!info.isFile || info.size > readingConfig.maxFileBytes) throw new Error('invalid_file');
      const data = await readFile(path);
      if (data.byteLength > readingConfig.maxFileBytes) throw new Error('file_too_large');
      return { name, type: 'application/octet-stream', size: data.byteLength, bytes: new Blob([Uint8Array.from(data)]) };
    },
  };
}
