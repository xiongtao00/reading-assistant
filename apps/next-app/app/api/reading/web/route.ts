import { z } from 'zod';
import { importWebPage } from '@libs/reading/web-service.server';
import { fetchPublicUrl, ReadingWebError } from '@libs/reading/web-network.server';
import { ReadingParseError } from '@libs/reading/content';
import { allowReadingWrite, readingJson, readingOwner } from '@/components/reading/server-owner';
export const runtime = 'nodejs';
const schema = z.object({ url: z.string().max(4096).optional(), documentId: z.string().regex(/^[0-9a-f]{64}$/).optional(), preserveHistory: z.boolean().optional() }).refine(value => !!value.url || !!value.documentId);
export async function POST(request: Request) {
  if (!allowReadingWrite(request)) return readingJson({ code: 'forbidden' }, 403);
  try {
    if (Number(request.headers.get('content-length')) > 8192) return readingJson({ code: 'invalid_request' }, 400);
    const reader = request.body?.getReader(); let size = 0; const chunks: Uint8Array[] = [];
    if (!reader) return readingJson({ code: 'invalid_request' }, 400);
    for (;;) { const part = await reader.read(); if (part.done) break; size += part.value.byteLength; if (size > 8192) { await reader.cancel(); return readingJson({ code: 'invalid_request' }, 400); } chunks.push(part.value); }
    const raw = Buffer.concat(chunks).toString('utf8');
    const parsed = schema.safeParse(JSON.parse(raw)); if (!parsed.success) return readingJson({ code: 'invalid_request' }, 400);
    const owner = await readingOwner(request), result = await importWebPage(owner.id, { ...parsed.data, preserveHistory: parsed.data.preserveHistory === true }, fetchPublicUrl, request.signal);
    return readingJson({ ...result, scope: owner.scope });
  } catch (error) {
    if (request.signal.aborted) return readingJson({ code: 'cancelled' }, 499);
    if (error instanceof SyntaxError) return readingJson({ code: 'invalid_request' }, 400);
    if (error instanceof ReadingWebError) return readingJson({ code: error.code }, error.code === 'not_found' ? 404 : error.code === 'web_busy' ? 429 : 422);
    if (error instanceof ReadingParseError) return readingJson({ code: error.code }, 422);
    console.error('reading web import failed', { error: error instanceof Error ? error.name : 'unknown' });
    return readingJson({ code: 'storage_unavailable' }, 503);
  }
}
