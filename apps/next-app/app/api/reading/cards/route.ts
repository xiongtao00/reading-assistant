import { listReadingDocuments } from '@libs/reading/documents';
import { readingOwner, readingJson, requireReadingAccount } from '@/components/reading/server-owner';
export const runtime = 'nodejs';
export async function GET(request: Request) {
  const loginRequired = await requireReadingAccount(request);
  if (loginRequired) return loginRequired;
  try {
    const owner = await readingOwner(request);
    const documents = await listReadingDocuments(owner.id);
    const cards = documents.flatMap(document => document.state.cards.filter(card => card.favorite).map(card => ({
      ...card, bookId: document.id, createdAt: card.createdAt,
      evaluation: { referenceAnswer: card.referenceAnswer, sourceText: card.sourceText, page: card.page, top: card.top },
    })));
    return readingJson({ cards });
  } catch (error) { console.error('reading cards failed', error); return readingJson({ code: 'storage_unavailable' }, 503); }
}
// Writes use the document's revision-checked PUT endpoint, preserving independent card IDs.
