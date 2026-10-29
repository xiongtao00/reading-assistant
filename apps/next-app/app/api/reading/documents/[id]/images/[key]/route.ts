import { getWebImage } from '@libs/reading/web-service.server';
import { readingJson, readingOwner } from '@/components/reading/server-owner';
export const runtime = 'nodejs';
export async function GET(request: Request, context: { params: Promise<{ id: string; key: string }> }) {
  try {
    const { id, key } = await context.params;
    if (!/^[0-9a-f]{64}$/.test(id) || !/^[0-9a-f]{64}$/.test(key)) return readingJson({ code: 'not_found' }, 404);
    const owner = await readingOwner(request), asset = await getWebImage(owner.id, id, key);
    if (!asset) return readingJson({ code: 'not_found' }, 404);
    return new Response(new Uint8Array(asset.bytes), { headers: { 'Content-Type': asset.type, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" } });
  } catch { return readingJson({ code: 'storage_unavailable' }, 503); }
}
