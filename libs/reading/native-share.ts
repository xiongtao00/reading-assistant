import type { ReadingFileSource } from './platform';

type NativeShareStorage = {
  write(path: string, data: string): Promise<string>;
  remove(path: string): Promise<void>;
};

/** Share needs a native URI; blob URLs are scoped to the WebView. */
export async function shareNativeReadingFile(
  file: ReadingFileSource,
  storage: NativeShareStorage,
  share: (uri: string) => Promise<unknown>,
) {
  if (file.bytes.size > 50 * 1024 * 1024) throw new Error('file_too_large');
  const safeName = file.name.split(/[\\/]/).pop()?.replace(/[^a-zA-Z0-9._-]/g, '_') || 'shared-file';
  const path = `reading-share/${crypto.randomUUID()}/${safeName}`;
  const bytes = new Uint8Array(await file.bytes.arrayBuffer());
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  const uri = await storage.write(path, btoa(binary));
  try {
    await share(uri);
  } finally {
    // A cleanup error must not mask the result of the share sheet.
    await storage.remove(path).catch(() => {});
  }
}
