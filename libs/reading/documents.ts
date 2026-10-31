import { readingConfig, type ReadingFormat } from '../../config/reading';
import { createHash } from 'node:crypto';
import { and, desc, eq, gt, isNull, lte } from 'drizzle-orm';
import { db, readingDocument, readingImportSnapshot, readingSyncOperation } from '@libs/database';
import { getReadingImport } from './imports';
import { resolvesReference } from './import-model';
import { emptyReadingState, readingStateSchema, type ReadingDocument, type ReadingState, type ReadingCard } from './session';

export const fileFingerprint = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
export const documentId = (ownerId: string, fingerprint: string, format?: ReadingFormat) =>
  createHash('sha256').update(`${ownerId}\0${format === 'markdown' || format === 'txt' || format === 'docx' || format === 'web' ? `${format}\0` : ''}${fingerprint}`).digest('hex');
const owned = (ownerId: string, id: string, includeDeleted = false) => and(eq(readingDocument.ownerId, ownerId), eq(readingDocument.id, id), ...(includeDeleted ? [] : [isNull(readingDocument.deletedAt)]));
function present(row: typeof readingDocument.$inferSelect): ReadingDocument {
  const state = readingStateSchema.parse(row.state);
  return { id: row.id, title: row.title, fingerprint: row.fingerprint, storageKey: row.storageKey, format: row.format as ReadingFormat, revision: row.revision, ...(state.identity ? { contentVersionId: state.identity.contentVersionId } : {}), state };
}
export async function getReadingDocument(ownerId: string, id: string) {
  const [row] = await db.select().from(readingDocument).where(owned(ownerId, id)).limit(1);
  if (!row) return null;
  const [snapshot] = await db.select({ snapshotId: readingImportSnapshot.snapshotId, parserId: readingImportSnapshot.parserId, parserVersion: readingImportSnapshot.parserVersion }).from(readingImportSnapshot).where(eq(readingImportSnapshot.documentId, id)).limit(1);
  return { ...present(row), ...(snapshot ? { import: { snapshotId: snapshot.snapshotId, modelVersion: 1 as const, parser: { id: snapshot.parserId, version: snapshot.parserVersion } } } : {}) };
}
export async function getReadingDeletionMarkers(ownerId: string, id: string) {
  const rows = await db.select({ deletedIds: readingSyncOperation.deletedIds }).from(readingSyncOperation)
    .where(and(eq(readingSyncOperation.ownerId, ownerId), eq(readingSyncOperation.documentId, id))).orderBy(desc(readingSyncOperation.revision)).limit(20);
  return [...new Set(rows.flatMap(row => Array.isArray(row.deletedIds) ? row.deletedIds.map(String) : []))];
}
export async function findReadingDocumentByFingerprint(ownerId: string, fingerprint: string, format: ReadingFormat) {
  const [row] = await db.select().from(readingDocument).where(and(eq(readingDocument.ownerId, ownerId), eq(readingDocument.fingerprint, fingerprint), eq(readingDocument.format, format), isNull(readingDocument.deletedAt))).limit(1);
  return row ? getReadingDocument(ownerId, row.id) : null;
}
export async function registerSyncedReadingDocument(ownerId: string, input: { id: string; fingerprint: string; title: string; format: ReadingFormat; syncMode: 'progress' | 'full'; identity?: ReadingState['identity'] }) {
  const existing = await getReadingDocument(ownerId, input.id);
  if (existing) return existing.fingerprint === input.fingerprint && existing.format === input.format ? { status: 'ready' as const, document: existing } : { status: 'conflict' as const };
  const match = await findReadingDocumentByFingerprint(ownerId, input.fingerprint, input.format);
  if (match) return { status: 'association_required' as const, document: match };
  const { identity, ...metadata } = input;
  await db.insert(readingDocument).values({ ...metadata, ownerId, state: readingStateSchema.parse({ ...emptyReadingState(), syncMode: input.syncMode, ...(identity ? { identity } : {}) }) }).onConflictDoNothing();
  const document = await getReadingDocument(ownerId, input.id);
  return document ? { status: 'ready' as const, document } : { status: 'conflict' as const };
}
export function legacyToCard(row: { id: string; question: string; answer: string; evaluation: unknown; createdAt?: Date | string }): ReadingCard {
  const value = (row.evaluation || {}) as Record<string, unknown>;
  const hash = createHash('sha256').update(`legacy:${row.id}`).digest('hex');
  const stableId = `${hash.slice(0,8)}-${hash.slice(8,12)}-4${hash.slice(13,16)}-a${hash.slice(17,20)}-${hash.slice(20,32)}`;
  const createdAt = row.createdAt && Number.isFinite(new Date(row.createdAt).getTime()) ? new Date(row.createdAt).toISOString() : new Date().toISOString();
  return {
    id: /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(row.id) ? row.id : stableId, createdAt, question: row.question,
    answer: row.answer || '', referenceAnswer: String(value.referenceAnswer || ''), sourceText: String(value.sourceText || ''),
    page: Number(value.page) || 1, top: Math.max(0, Number(value.top) || 0),
    favorite: value.favorite !== false, submitted: value.submitted === true,
    showReference: value.showReference === true, closed: false,
  };
}
export async function openReadingDocument(ownerId: string, fingerprint: string, title: string, format: ReadingFormat) {
  const id = documentId(ownerId, fingerprint, format);
  const existing = await getReadingDocument(ownerId, id);
  if (existing) return existing;
  const state = { ...emptyReadingState(), syncMode: format === 'web' ? readingConfig.defaultWebSyncMode : readingConfig.defaultSyncMode };
  // A filename alone cannot prove file identity. Legacy records require explicit
  // local import so different documents with the same name never inherit cards.
  readingStateSchema.parse(state);
  await db.insert(readingDocument).values({ id, ownerId, fingerprint, title, format, syncMode: state.syncMode || 'local', state })
    .onConflictDoNothing({ target: readingDocument.id });
  return (await getReadingDocument(ownerId, id))!;
}
export async function saveReadingDocument(ownerId: string, id: string, revision: number, state: ReadingState, operationId?: string) {
  const normalizedState = readingStateSchema.parse(state);
  if (ownerId.startsWith('user:') && normalizedState.syncMode === 'local') {
    const document = await getReadingDocument(ownerId, id);
    return document ? { status: 'local' as const, document } : { status: 'missing' as const };
  }
  const current = await getReadingDocument(ownerId, id);
  if (!current) return { status: 'missing' as const };
  if (operationId) {
    const [completed] = await db.select({ revision: readingSyncOperation.revision }).from(readingSyncOperation)
      .where(and(eq(readingSyncOperation.id, operationId), eq(readingSyncOperation.ownerId, ownerId), eq(readingSyncOperation.documentId, id))).limit(1);
    if (completed) return { status: 'saved' as const, document: { ...current, revision: completed.revision } };
  }
  if (current.state.identity) {
    if (normalizedState.identity && JSON.stringify(normalizedState.identity) !== JSON.stringify(current.state.identity)) return { status: 'conflict' as const };
    normalizedState.identity = current.state.identity;
  }
  for (const card of normalizedState.cards) {
    const previous = current.state.cards.find(value => value.id === card.id);
    if (!previous) continue;
    if (previous.relocatedFrom) {
      if (card.relocatedFrom && JSON.stringify(card.relocatedFrom) !== JSON.stringify(previous.relocatedFrom)) return { status: 'conflict' as const };
      if (card.sourceText !== previous.sourceText && !card.sourceReference) return { status: 'invalid_reference' as const };
      card.relocatedFrom = previous.relocatedFrom;
    }
    if ((!card.sourceReference && previous.sourceReference || !card.sourceRanges && previous.sourceRanges) && (card.sourceText !== previous.sourceText || card.page !== previous.page)) return { status: 'invalid_reference' as const };
    card.sourceReference ??= previous.sourceReference;
    card.sourceRanges ??= previous.sourceRanges;
  }
  for (const mark of normalizedState.marks || []) {
    const previous = current.state.marks?.find(value => value.id === mark.id);
    if (!previous) continue;
    if (previous.relocatedFrom) {
      if (mark.relocatedFrom && JSON.stringify(mark.relocatedFrom) !== JSON.stringify(previous.relocatedFrom)) return { status: 'conflict' as const };
      mark.relocatedFrom = previous.relocatedFrom;
    }
    if (!mark.sourceRanges && previous.sourceRanges && (mark.sourceText !== previous.sourceText || mark.page !== previous.page)) return { status: 'invalid_reference' as const };
    mark.sourceRanges ??= previous.sourceRanges;
  }
  const references = normalizedState.cards.flatMap(card => card.sourceReference ? [card.sourceReference] : []);
  if (references.length) {
    const snapshot = await getReadingImport(ownerId, id);
    if (!snapshot && normalizedState.syncMode !== 'progress') return { status: (await getReadingDocument(ownerId, id)) ? 'invalid_reference' as const : 'missing' as const };
    if (snapshot && references.some(reference => !resolvesReference(snapshot, reference))) return { status: 'invalid_reference' as const };
  }
  const [row] = await db.update(readingDocument).set({ state: normalizedState, syncMode: normalizedState.syncMode || 'local', revision: revision + 1, updatedAt: new Date() })
    .where(and(owned(ownerId, id), eq(readingDocument.revision, revision))).returning();
  if (row) {
    if (operationId) {
      const currentCardIds = new Set(normalizedState.cards.map(card => `card:${card.id}`));
      const currentMarkIds = new Set((normalizedState.marks || []).map(mark => `mark:${mark.id}`));
      const deletedIds = [...current.state.cards.map(card => `card:${card.id}`).filter(value => !currentCardIds.has(value)), ...(current.state.marks || []).map(mark => `mark:${mark.id}`).filter(value => !currentMarkIds.has(value))];
      await db.insert(readingSyncOperation).values({ id: operationId, ownerId, documentId: id, revision: row.revision, deletedIds }).onConflictDoNothing();
    }
    return { status: 'saved' as const, document: present(row) };
  }
  if (operationId) {
    const [completed] = await db.select({ revision: readingSyncOperation.revision }).from(readingSyncOperation)
      .where(and(eq(readingSyncOperation.id, operationId), eq(readingSyncOperation.ownerId, ownerId), eq(readingSyncOperation.documentId, id))).limit(1);
    if (completed) return { status: 'saved' as const, document: { ...(await getReadingDocument(ownerId, id))!, revision: completed.revision } };
  }
  return { status: (await getReadingDocument(ownerId, id)) ? 'conflict' as const : 'missing' as const };
}
export async function setReadingStorageKey(ownerId: string, id: string, storageKey: string) {
  const [row] = await db.update(readingDocument).set({ storageKey, updatedAt: new Date() }).where(owned(ownerId, id)).returning({ id: readingDocument.id });
  return Boolean(row);
}
export async function listReadingDocuments(ownerId: string) {
  const rows = await db.select().from(readingDocument).where(eq(readingDocument.ownerId, ownerId));
  return rows.filter(row => !row.deletedAt).map(present);
}

export async function listTrashedReadingDocuments(ownerId: string, now = new Date()) {
  return db.select({ id: readingDocument.id, title: readingDocument.title, format: readingDocument.format, purgeAt: readingDocument.purgeAt })
    .from(readingDocument).where(and(eq(readingDocument.ownerId, ownerId), gt(readingDocument.purgeAt, now)));
}

export async function trashReadingDocument(ownerId: string, id: string, now = new Date()) {
  const purgeAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  const [row] = await db.update(readingDocument).set({ deletedAt: now, purgeAt, updatedAt: now }).where(owned(ownerId, id)).returning({ id: readingDocument.id });
  return Boolean(row);
}

export async function restoreReadingDocument(ownerId: string, id: string, now = new Date()) {
  const [row] = await db.update(readingDocument).set({ deletedAt: null, purgeAt: null, updatedAt: now }).where(and(owned(ownerId, id, true), gt(readingDocument.purgeAt, now))).returning({ id: readingDocument.id });
  return Boolean(row);
}

export async function purgeExpiredReadingDocuments(now = new Date()) {
  const rows = await db.delete(readingDocument).where(lte(readingDocument.purgeAt, now)).returning({ id: readingDocument.id });
  return rows.map(row => row.id);
}
