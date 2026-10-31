/** Server-side persistence for immutable normalized imports. Normalized snapshots store resource descriptors, never image bytes. */
import { createHash } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import { db, readingDocument, readingImportSnapshot } from '@libs/database';
import { readingConfig } from '../../config/reading';
import { ReadingParseError, type ReadableContent } from './text-parser';
import { z } from 'zod';
import type { ReadingImportSnapshot, ReadingSource } from './import-model';

const snapshotImageSchema = z.object({ src: z.string().max(4096), alt: z.string().max(20000), width: z.number().finite().positive().optional(), height: z.number().finite().positive().optional() }).strict();
const snapshotVideoSchema = z.object({ provider: z.literal('wechat'), id: z.string().max(4096), aspectRatio: z.number().finite().positive(), poster: snapshotImageSchema.optional() }).strict();
const snapshotBlockSchema = z.object({
  id: z.string().max(100), text: z.string().max(readingConfig.maxTextCharacters), kind: z.enum(['paragraph', 'heading', 'code', 'markdown', 'image', 'video']),
  paragraph: z.number().int().min(1).max(100000).optional(), page: z.number().int().min(1).max(100000).optional(),
  level: z.number().int().min(1).max(6).optional(), markdown: z.string().max(readingConfig.maxTextCharacters).optional(),
  href: z.string().max(4096).optional(), link: z.string().max(4096).optional(), chapter: z.string().max(20000).optional(), image: snapshotImageSchema.optional(), video: snapshotVideoSchema.optional(),
  links: z.array(z.object({ start: z.number().int().min(0), end: z.number().int().min(0), url: z.string().max(4096) }).strict()).max(20000).optional(),
  table: z.object({ id: z.string().max(100), cells: z.array(z.object({ text: z.string().max(readingConfig.maxTextCharacters), header: z.boolean(), colSpan: z.number().int().min(1).max(1000), rowSpan: z.number().int().min(1).max(1000), images: z.array(snapshotImageSchema).max(1000).optional(), videos: z.array(snapshotVideoSchema).max(1000).optional() }).strict()).max(10000) }).strict().optional(),
}).strict();
const deviceSnapshotSchema = z.object({
  documentId: z.string().regex(/^[0-9a-f]{64}$/), snapshotId: z.string().regex(/^[0-9a-f]{64}$/), modelVersion: z.literal(1), createdAt: z.string().datetime(),
  parser: z.object({ id: z.string().max(100), version: z.literal('1') }).strict(),
  source: z.object({ kind: z.literal('file'), name: z.string().max(1024), format: z.enum(['pdf', 'txt', 'markdown', 'epub', 'docx']), fingerprint: z.string().regex(/^[0-9a-f]{64}$/), mediaType: z.string().max(255), byteLength: z.number().int().min(0).max(readingConfig.maxFileBytes) }).strict(),
  content: z.object({ title: z.string().max(1024), blocks: z.array(snapshotBlockSchema).max(readingConfig.maxParagraphs), imageSources: z.array(z.string().max(4096)).max(20000).optional() }).strict(),
  resources: z.array(z.object({ path: z.string().max(4096), mediaType: z.string().max(255), byteLength: z.number().int().min(0).max(readingConfig.maxExpandedBytes), fingerprint: z.string().regex(/^[0-9a-f]{64}$/) }).strict()).max(20000),
}).strict();

export function validateDeviceReadingSnapshot(value: unknown, id: string, fingerprint: string) {
  deviceSnapshotSchema.parse(value);
  const snapshot = value as ReadingImportSnapshot;
  if (snapshot.documentId !== id || snapshot.source.fingerprint !== fingerprint || snapshot.source.kind !== 'file' || snapshot.parser.id !== `reading-${snapshot.source.format}`) throw new Error('invalid_snapshot');
  const data = { documentId: snapshot.documentId, modelVersion: snapshot.modelVersion, parser: snapshot.parser, source: snapshot.source, content: snapshot.content, resources: snapshot.resources };
  if (createHash('sha256').update(JSON.stringify(data)).digest('hex') !== snapshot.snapshotId) throw new Error('invalid_snapshot');
  if (snapshot.content.blocks.reduce((sum, block) => sum + block.text.length + (typeof block.markdown === 'string' ? block.markdown.length : 0), 0) > readingConfig.maxTextCharacters) throw new ReadingParseError('text_too_large');
  return snapshot;
}

export async function saveDeviceReadingSnapshot(ownerId: string, snapshot: ReadingImportSnapshot) {
  const [document] = await db.select({ id: readingDocument.id, fingerprint: readingDocument.fingerprint }).from(readingDocument)
    .where(and(eq(readingDocument.id, snapshot.documentId), eq(readingDocument.ownerId, ownerId), isNull(readingDocument.deletedAt))).limit(1);
  if (!document) throw new Error('Import document not found');
  validateDeviceReadingSnapshot(snapshot, document.id, document.fingerprint);
  await db.insert(readingImportSnapshot).values({ documentId: snapshot.documentId, snapshotId: snapshot.snapshotId, parserId: snapshot.parser.id, parserVersion: snapshot.parser.version, modelVersion: 1, payload: snapshot }).onConflictDoNothing();
  const saved = await getReadingImport(ownerId, document.id);
  if (saved?.snapshotId !== snapshot.snapshotId) throw new Error('snapshot_conflict');
}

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
