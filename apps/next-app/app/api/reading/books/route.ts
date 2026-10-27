import { listReadingDocuments } from '@libs/reading/documents';
import { readingOwner, readingJson } from '@/components/reading/server-owner';
export const runtime = 'nodejs';
export async function GET(request: Request) {
  try { const owner = await readingOwner(request); return readingJson({ books: await listReadingDocuments(owner.id) }); }
  catch (error) { console.error('reading books failed', error); return readingJson({ code: 'storage_unavailable' }, 503); }
}
