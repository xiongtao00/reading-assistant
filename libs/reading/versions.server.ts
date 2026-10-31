import { randomUUID } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import { db, readingDocument, readingDocumentVersion } from '@libs/database';
import { readingStateSchema } from './session';

/** Content versions are immutable and always resolved through the owning document. */
export async function ensureReadingVersion(ownerId: string, documentId: string, fingerprint: string) {
  const [document] = await db.select({ id: readingDocument.id, state: readingDocument.state }).from(readingDocument)
    .where(and(eq(readingDocument.id, documentId), eq(readingDocument.ownerId, ownerId), isNull(readingDocument.deletedAt))).limit(1);
  if (!document) return null;
  const [existing] = await db.select().from(readingDocumentVersion)
    .where(and(eq(readingDocumentVersion.documentId, documentId), eq(readingDocumentVersion.fingerprint, fingerprint))).limit(1);
  if (existing) return existing;
  const identity = readingStateSchema.parse(document.state).identity;
  const version = { id: identity?.contentVersionId || randomUUID(), documentId, fingerprint, createdAt: new Date() };
  await db.insert(readingDocumentVersion).values(version).onConflictDoNothing();
  const [saved] = await db.select().from(readingDocumentVersion)
    .where(and(eq(readingDocumentVersion.documentId, documentId), eq(readingDocumentVersion.fingerprint, fingerprint))).limit(1);
  return saved;
}
