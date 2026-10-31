import { listReadingDocuments, listTrashedReadingDocuments } from '@libs/reading/documents';
import { readingOwner, readingJson, requireReadingAccount } from '@/components/reading/server-owner';
export const runtime = 'nodejs';
export async function GET(request: Request) {
  try {
    if (new URL(request.url).searchParams.get('trash') === '1') {
      const required = await requireReadingAccount(request); if (required) return required;
      const owner = await readingOwner(request);
      return readingJson({ books: await listTrashedReadingDocuments(owner.id) });
    }
    const summary = new URL(request.url).searchParams.get('summary') === '1';
    if (summary) { const required = await requireReadingAccount(request); if (required) return required; }
    const owner = await readingOwner(request);
    const books = await listReadingDocuments(owner.id);
    return readingJson({ books: summary ? books.filter(book => book.state.syncMode === 'progress' || book.state.syncMode === 'full').map(book => ({ id: book.id, title: book.title, format: book.format, downloadable: book.state.syncMode === 'full' && Boolean(book.storageKey) })) : books });
  }
  catch (error) { console.error('reading books failed', error); return readingJson({ code: 'storage_unavailable' }, 503); }
}
