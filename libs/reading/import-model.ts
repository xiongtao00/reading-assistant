import { z } from 'zod';
import type { ReadingFormat, ReadingFileFormat } from '../../config/reading';
import type { ReadableContent } from './text-parser';

/** A citation always belongs to one immutable import, never to the latest parser output. */
export const readingReferenceSchema = z.object({
  snapshotId: z.string().regex(/^[0-9a-f]{64}$/),
  locator: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('page'), page: z.number().int().min(1).max(100000), top: z.number().min(0).max(100000) }),
    z.object({ kind: z.literal('block'), blockId: z.string().min(1).max(100), paragraph: z.number().int().min(1).max(100000), href: z.string().max(4096).optional() }),
  ]),
});
export type ReadingReference = z.infer<typeof readingReferenceSchema>;
export type ReadingImportSummary = { snapshotId: string; modelVersion: 1; parser: { id: string; version: string } };
export type ReadingSource =
  | { kind: 'file'; name: string; format: ReadingFileFormat; fingerprint: string; mediaType: string; byteLength: number }
  | { kind: 'web'; url: string; finalUrl: string; fetchedAt: string; fingerprint: string; previousDocumentId?: string };
export type ReadingImportSnapshot = ReadingImportSummary & {
  documentId: string; createdAt: string; source: ReadingSource;
  content: Omit<ReadableContent, 'assets' | 'basePath'>;
  resources: Array<{ path: string; mediaType: string; byteLength: number; fingerprint: string }>;
};
export function referenceFor(snapshotId: string, format: ReadingFormat, content: ReadableContent | undefined, page: number, top: number): ReadingReference | undefined {
  if (format === 'pdf') return { snapshotId, locator: { kind: 'page', page, top } };
  const block = content?.blocks.find(block => block.paragraph === page);
  return block ? { snapshotId, locator: { kind: 'block', blockId: block.id, paragraph: page, ...(block.href ? { href: block.href } : {}) } } : undefined;
}
export function resolvesReference(snapshot: ReadingImportSnapshot, reference: ReadingReference): boolean {
  if (snapshot.snapshotId !== reference.snapshotId) return false;
  const locator = reference.locator;
  if (locator.kind === 'page') return snapshot.source.kind === 'file' && snapshot.source.format === 'pdf' && snapshot.content.blocks.some(block => block.page === locator.page);
  return snapshot.content.blocks.some(block => block.id === locator.blockId && block.paragraph === locator.paragraph && block.href === locator.href);
}

export type ReadingWebVersion = { id: string; title: string; fetchedAt: string };
