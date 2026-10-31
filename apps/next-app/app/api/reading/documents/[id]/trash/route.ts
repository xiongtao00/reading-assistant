import { restoreReadingDocument, trashReadingDocument } from '@libs/reading/documents';
import { allowReadingWrite, readingJson, readingOwner, requireReadingAccount } from '@/components/reading/server-owner';

export const runtime = 'nodejs';

async function documentId(params: Promise<{ id: string }>) {
  const { id } = await params;
  return /^[0-9a-f]{64}$/.test(id) ? id : null;
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!allowReadingWrite(request)) return readingJson({ code: 'forbidden' }, 403);
  const loginRequired = await requireReadingAccount(request);
  if (loginRequired) return loginRequired;
  const id = await documentId(context.params);
  if (!id) return readingJson({ code: 'not_found' }, 404);
  const owner = await readingOwner(request);
  return (await trashReadingDocument(owner.id, id)) ? readingJson({ status: 'trashed', restoreDays: 30 }) : readingJson({ code: 'not_found' }, 404);
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!allowReadingWrite(request)) return readingJson({ code: 'forbidden' }, 403);
  const loginRequired = await requireReadingAccount(request);
  if (loginRequired) return loginRequired;
  const id = await documentId(context.params);
  if (!id) return readingJson({ code: 'not_found' }, 404);
  const owner = await readingOwner(request);
  return (await restoreReadingDocument(owner.id, id)) ? readingJson({ status: 'restored' }) : readingJson({ code: 'not_found' }, 404);
}
