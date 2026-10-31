import { fileFingerprint, getReadingDocument, setReadingStorageKey } from '@libs/reading/documents';
import { readingConfig } from '@libs/reading/session';
import { allowReadingWrite, readingJson, readingOwner, requireReadingAccount } from '@/components/reading/server-owner';

export const runtime = 'nodejs';

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!allowReadingWrite(request)) return readingJson({ code: 'forbidden' }, 403);
  const loginRequired = await requireReadingAccount(request);
  if (loginRequired) return loginRequired;
  const { id } = await context.params;
  if (!/^[0-9a-f]{64}$/.test(id)) return readingJson({ code: 'not_found' }, 404);
  if (Number(request.headers.get('content-length')) > readingConfig.maxFileBytes) return readingJson({ code: 'file_too_large' }, 413);
  try {
    const owner = await readingOwner(request);
    const document = await getReadingDocument(owner.id, id);
    if (!document) return readingJson({ code: 'not_found' }, 404);
    if (document.state.syncMode !== 'full') return readingJson({ code: 'full_sync_required' }, 409);
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (bytes.byteLength > readingConfig.maxFileBytes) return readingJson({ code: 'file_too_large' }, 413);
    if (fileFingerprint(bytes) !== document.fingerprint) return readingJson({ code: 'content_mismatch' }, 409);
    const { storage } = await import('@libs/storage');
    const upload = await storage.uploadFile({ file: Buffer.from(bytes), fileName: document.fingerprint, contentType: request.headers.get('content-type') || 'application/octet-stream', folder: `reading/${owner.id}/${id}` });
    await setReadingStorageKey(owner.id, id, upload.key);
    return readingJson({ storageKey: upload.key, size: upload.size });
  } catch (error) {
    console.error('reading file upload failed', error);
    return readingJson({ code: 'storage_unavailable' }, 503);
  }
}

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!allowReadingWrite(request)) return readingJson({ code: 'forbidden' }, 403);
  const loginRequired = await requireReadingAccount(request);
  if (loginRequired) return loginRequired;
  const { id } = await context.params;
  if (!/^[0-9a-f]{64}$/.test(id)) return readingJson({ code: 'not_found' }, 404);
  try {
    const owner = await readingOwner(request);
    const document = await getReadingDocument(owner.id, id);
    if (!document?.storageKey || document.state.syncMode !== 'full') return readingJson({ code: 'not_found' }, 404);
    const { storage } = await import('@libs/storage');
    const signed = await storage.generateSignedUrl({ key: document.storageKey, operation: 'get', expiresIn: 300 });
    return readingJson({ url: signed.url, expiresAt: signed.expiresAt.toISOString() });
  } catch (error) {
    console.error('reading file download failed', error);
    return readingJson({ code: 'storage_unavailable' }, 503);
  }
}
