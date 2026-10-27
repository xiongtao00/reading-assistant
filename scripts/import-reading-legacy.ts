/** Explicit, local-only recovery of records written before ownership existed. */
import { readFile } from 'node:fs/promises';
import { and, eq, isNull, or } from 'drizzle-orm';
import { db, readingDocument, readingCard } from '../libs/database';
import { fileFingerprint, getReadingDocument, legacyToCard, saveReadingDocument } from '../libs/reading/documents';
import { readingStateSchema } from '../libs/reading/session';

async function main() {
  const args = process.argv.slice(2);
  const value = (name: string) => args[args.indexOf(name) + 1];
  if (!args.includes('--confirm-unowned') || !['--document', '--file', '--book', '--source'].every(name => args.includes(name) && value(name))) {
    throw new Error('Usage: node --import tsx scripts/import-reading-legacy.ts --document ID --file PDF --book OLD_FILENAME --source JSON_PATH_OR_database --confirm-unowned');
  }
  const id = value('--document');
  const [row] = await db.select().from(readingDocument).where(eq(readingDocument.id, id)).limit(1);
  if (!row) throw new Error('Open the file in the reader first, then copy its document ID.');
  if (fileFingerprint(await readFile(value('--file'))) !== row.fingerprint) throw new Error('File content does not match the target document.');
  const source = value('--source');
  const oldRows: Array<{ id: string; question: string; answer: string; evaluation: unknown; favorite?: boolean; createdAt?: string | Date; bookId: string; userId?: string | null }> = source === 'database'
    ? await db.select().from(readingCard).where(and(row.ownerId.startsWith('user:') ? or(isNull(readingCard.userId), eq(readingCard.userId, row.ownerId.slice(5))) : isNull(readingCard.userId), eq(readingCard.bookId, value('--book'))))
    : (JSON.parse(await readFile(source, 'utf8')) as { cards: typeof oldRows }).cards;
  if (!Array.isArray(oldRows)) throw new Error('Invalid legacy file.');
  const document = (await getReadingDocument(row.ownerId, id))!;
  const existingIds = new Set(document.state.cards.map(card => card.id));
  const additions = oldRows.filter(card => (!card.userId || row.ownerId === `user:${card.userId}`) && card.bookId === value('--book')).map(card => legacyToCard({
    ...card, evaluation: { ...(card.evaluation as Record<string, unknown>), ...(card.favorite === undefined ? {} : { favorite: card.favorite }) },
  })).filter(card => !existingIds.has(card.id));
  const state = readingStateSchema.parse({ ...document.state, cards: [...document.state.cards, ...additions] });
  const result = await saveReadingDocument(row.ownerId, id, document.revision, state);
  if (result.status !== 'saved') throw new Error('Document changed during import. Retry after closing other tabs.');
  console.log(`Imported ${additions.length} cards. Legacy data was preserved. Reopen the file to restore.`);
}
main().then(() => process.exit(0)).catch(error => { console.error(error.message); process.exit(1); });
