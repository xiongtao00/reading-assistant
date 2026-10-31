import { z } from 'zod';
import { registerSyncedReadingDocument } from '@libs/reading/documents';
import { saveDeviceReadingSnapshot, validateDeviceReadingSnapshot } from '@libs/reading/imports';
import { ensureReadingVersion } from '@libs/reading/versions.server';
import { ReadingParseError } from '@libs/reading/content';
import { readingStateSchema } from '@libs/reading/session';
import { readingProtocolStatus } from '@libs/reading/protocol';
import { allowReadingWrite, readingJson, readingOwner, requireReadingAccount } from '@/components/reading/server-owner';

export const runtime = 'nodejs';
const schema = z.object({
  id: z.string().regex(/^[0-9a-f]{64}$/), fingerprint: z.string().regex(/^[0-9a-f]{64}$/),
  title: z.string().min(1).max(1024), format: z.enum(['pdf', 'txt', 'markdown', 'epub', 'docx']),
  syncMode: z.enum(['progress', 'full']), snapshot: z.unknown().optional(),
  identity: readingStateSchema.shape.identity,
}).strict();
const maxBytes = 12 * 1024 * 1024;

export async function POST(request: Request) {
  if (!allowReadingWrite(request)) return readingJson({ code: 'forbidden' }, 403);
  const loginRequired = await requireReadingAccount(request);
  if (loginRequired) return loginRequired;
  try {
    if (readingProtocolStatus(request.headers.get('x-reading-protocol')) === 'unsupported') return readingJson({ code: 'unsupported_protocol', supported: '1' }, 426);
    if (Number(request.headers.get('content-length')) > maxBytes) return readingJson({ code: 'too_large' }, 413);
    const reader = request.body?.getReader();
    if (!reader) return readingJson({ code: 'invalid_request' }, 400);
    const chunks: Uint8Array[] = []; let size = 0;
    for (;;) {
      const part = await reader.read(); if (part.done) break;
      size += part.value.byteLength;
      if (size > maxBytes) { await reader.cancel(); return readingJson({ code: 'too_large' }, 413); }
      chunks.push(part.value);
    }
    const input = schema.parse(JSON.parse(Buffer.concat(chunks).toString('utf8')));
    if (input.syncMode === 'progress' && input.snapshot !== undefined) return readingJson({ code: 'snapshot_not_allowed' }, 400);
    const snapshot = input.syncMode === 'full' && input.snapshot !== undefined ? validateDeviceReadingSnapshot(input.snapshot, input.id, input.fingerprint) : null;
    if (snapshot?.source.kind === 'file' && snapshot.source.format !== input.format) return readingJson({ code: 'invalid_snapshot' }, 400);
    const owner = await readingOwner(request);
    const { snapshot: ignored, ...metadata } = input;
    const result = await registerSyncedReadingDocument(owner.id, metadata);
    if (result.status === 'association_required') return readingJson({ code: result.status, candidate: result.document }, 409);
    if (result.status !== 'ready') return readingJson({ code: result.status }, 409);
    if (input.syncMode === 'full' && !snapshot && !result.document.import) return readingJson({ code: 'snapshot_required' }, 400);
    if (snapshot) await saveDeviceReadingSnapshot(owner.id, snapshot);
    const version = await ensureReadingVersion(owner.id, input.id, input.fingerprint);
    return readingJson({ document: { ...result.document, ...(version ? { contentVersionId: version.id } : {}) } });
  } catch (error) {
    if (error instanceof ReadingParseError) return readingJson({ code: error.code }, 413);
    if (error instanceof SyntaxError || error instanceof z.ZodError || (error instanceof Error && error.message === 'invalid_snapshot')) return readingJson({ code: 'invalid_request' }, 400);
    console.error('reading sync registration failed', error);
    return readingJson({ code: 'sync_failed' }, 503);
  }
}
