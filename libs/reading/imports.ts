/** Server-side persistence for immutable normalized imports. Normalized snapshots store resource descriptors, never image bytes. */
import { createHash } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import { db, readingDocument, readingImportSnapshot } from '@libs/database';
import { readingConfig } from '../../config/reading';
import { ReadingParseError, type ReadableContent } from './text-parser';
import type { ReadingImportSnapshot, ReadingSource } from './import-model';

export async function getReadingImport(ownerId: string, documentId: string) {
  const [row] = await db.select({ payload: readingImportSnapshot.payload }).from(readingImportSnapshot)
    .innerJoin(readingDocument, eq(readingImportSnapshot.documentId, readingDocument.id))
    .where(and(eq(readingDocument.id, documentId), eq(readingDocument.ownerId, ownerId), isNull(readingDocument.deletedAt))).limit(1);
  return row ? row.payload as ReadingImportSnapshot : null;
}
export async function saveReadingImport(ownerId: string, documentId: string, source: ReadingSource, content: ReadableContent) {
  const existing = await getReadingImport(ownerId, documentId);
  if (existing) return existing;
  const [owned] = await db.select({ id: readingDocument.id }).from(readingDocument)
    .where(and(eq(readingDocument.id, documentId), eq(readingDocument.ownerId, ownerId), isNull(readingDocument.deletedAt))).limit(1);
  if (!owned) throw new Error('Import document not found');
  if (content.blocks.length > readingConfig.maxParagraphs || content.blocks.reduce((sum, block) => sum + block.text.length + (block.markdown?.length || 0), 0) > readingConfig.maxTextCharacters) throw new ReadingParseError('text_too_large');
  const resources = Object.entries(content.assets || {}).map(([path, asset]) => ({ path, mediaType: asset.type, byteLength: asset.bytes.byteLength, fingerprint: createHash('sha256').update(asset.bytes).digest('hex') }));
  const normalized = { title: content.title, blocks: content.blocks, ...(content.imageSources ? { imageSources: content.imageSources } : {}) };
  const parser = { id: source.kind === 'file' ? `reading-${source.format}` : 'reading-web', version: '1' };
  const data = { documentId, modelVersion: 1 as const, parser, source, content: normalized, resources };
  // createdAt is deliberately excluded: retries and concurrent opens have identical identities.
  const snapshotId = createHash('sha256').update(JSON.stringify(data)).digest('hex');
  const snapshot: ReadingImportSnapshot = { ...data, snapshotId, createdAt: new Date().toISOString() };
  await db.insert(readingImportSnapshot).values({ documentId, snapshotId, parserId: parser.id, parserVersion: parser.version, modelVersion: 1, payload: snapshot })
    .onConflictDoNothing({ target: readingImportSnapshot.documentId });
  return (await getReadingImport(ownerId, documentId))!;
}

export function createReadingImportSnapshot(documentId: string, source: ReadingSource, content: ReadableContent): ReadingImportSnapshot {
  const resources = Object.entries(content.assets || {}).map(([path, asset]) => ({ path, mediaType: asset.type, byteLength: asset.bytes.byteLength, fingerprint: createHash('sha256').update(asset.bytes).digest('hex') }));
  const normalized = { title: content.title, blocks: content.blocks, ...(content.imageSources ? { imageSources: content.imageSources } : {}) };
  const parser = { id: source.kind === 'file' ? `reading-${source.format}` : 'reading-web', version: '1' };
  const data = { documentId, modelVersion: 1 as const, parser, source, content: normalized, resources };
  const snapshotId = createHash('sha256').update(JSON.stringify(data)).digest('hex');
  return { ...data, snapshotId, createdAt: new Date().toISOString() };
}
