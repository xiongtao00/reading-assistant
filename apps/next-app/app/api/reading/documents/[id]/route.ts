import { listWebVersions } from '@libs/reading/web-service.server';
import { getReadingImport } from '@libs/reading/imports';
import { z } from 'zod';
import { getReadingDeletionMarkers, getReadingDocument, saveReadingDocument } from '@libs/reading/documents';
import { readingStateSchema } from '@libs/reading/session';
import { readingConfig } from '@libs/reading/session';
import { readingProtocolStatus } from '@libs/reading/protocol';
import { readingOwner, allowReadingWrite, readingJson, requireReadingAccount } from '@/components/reading/server-owner';
export const runtime = 'nodejs';
const payloadSchema = z.object({ revision: z.number().int().min(0), state: readingStateSchema, operationId: z.string().uuid().optional() });
async function resolve(request: Request, params: Promise<{ id: string }>) {
  const { id } = await params;
  if (!/^[0-9a-f]{64}$/.test(id)) return null;
  return { id, owner: await readingOwner(request) };
}
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    if (readingProtocolStatus(request.headers.get('x-reading-protocol')) === 'unsupported') return readingJson({ code: 'unsupported_protocol', supported: '1' }, 426);
    const access = await resolve(request, context.params);
    const document = access && await getReadingDocument(access.owner.id, access.id);
    return document ? readingJson({ document, scope: access!.owner.scope, deletedIds: await getReadingDeletionMarkers(access!.owner.id, access!.id), ...(document.format === 'web' ? { versions: await listWebVersions(access!.owner.id, access!.id) } : {}), ...(new URL(request.url).searchParams.get('snapshot') === '1' ? { snapshot: await getReadingImport(access!.owner.id, access!.id) } : {}) }) : readingJson({ code: 'not_found' }, 404);
  } catch (error) { console.error('reading load failed', error); return readingJson({ code: 'storage_unavailable' }, 503); }
}
export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!allowReadingWrite(request)) return readingJson({ code: 'forbidden' }, 403);
  const loginRequired = await requireReadingAccount(request);
  if (loginRequired) return loginRequired;
  try {
    if (Number(request.headers.get('content-length')) > readingConfig.maxStateBytes) return readingJson({ code: 'too_large' }, 413);
    const raw = await request.text();
    if (new TextEncoder().encode(raw).length > readingConfig.maxStateBytes) return readingJson({ code: 'too_large' }, 413);
    const parsed = payloadSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return readingJson({ code: 'invalid_request' }, 400);
    const access = await resolve(request, context.params);
    if (!access) return readingJson({ code: 'not_found' }, 404);
    const result = await saveReadingDocument(access.owner.id, access.id, parsed.data.revision, parsed.data.state, parsed.data.operationId);
    return result.status === 'saved' || result.status === 'local' ? readingJson({ document: result.document, persisted: result.status === 'saved' })
      : readingJson({ code: result.status }, result.status === 'conflict' ? 409 : result.status === 'invalid_reference' ? 400 : 404);
  } catch (error) {
    if (error instanceof SyntaxError) return readingJson({ code: 'invalid_request' }, 400);
    console.error('reading save failed', error); return readingJson({ code: 'storage_unavailable' }, 503);
  }
}
