import { getWebVideo } from '@libs/reading/web-service.server';
import { ReadingWebError } from '@libs/reading/web-network.server';
import { allowReadingWrite, readingJson, readingOwner } from '@/components/reading/server-owner';
export const runtime = 'nodejs';
export async function GET(request: Request, context: { params: Promise<{ id: string; vid: string }> }) {
  if (!allowReadingWrite(request)) return readingJson({ code: 'forbidden' }, 403);
  try {
    const { id, vid } = await context.params;
    if (!/^[0-9a-f]{64}$/.test(id) || !/^wxv_[\w-]{1,80}$/.test(vid)) return readingJson({ code: 'not_found' }, 404);
    const owner = await readingOwner(request), video = await getWebVideo(owner.id, id, vid, request.headers.get('range'), request.signal);
    return new Response(new Uint8Array(video.bytes), { status: video.status, headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(video.bytes.length), 'Accept-Ranges': 'bytes', ...(video.contentRange ? { 'Content-Range': video.contentRange } : {}), 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" } });
  } catch (error) {
    if (request.signal.aborted) return readingJson({ code: 'cancelled' }, 499);
    if (error instanceof ReadingWebError) return readingJson({ code: error.code }, error.code === 'not_found' ? 404 : error.code === 'invalid_url' ? 416 : error.code === 'web_busy' ? 429 : 422);
    return readingJson({ code: 'fetch_failed' }, 503);
  }
}
