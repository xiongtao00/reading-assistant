import { readingReferenceSchema, type ReadingImportSummary } from './import-model';
import type { ReadingFormat } from '../../config/reading';
import { z } from 'zod';
import { readingConfig, type ReadingSyncMode } from '../../config/reading';
export { readingConfig };
export { readingFileAccept, readingFormat } from '../../config/reading';

export const sourceRangesSchema = z.array(z.object({ page: z.number().int().min(1).max(100000), start: z.number().int().min(0).max(2000000), end: z.number().int().min(1).max(2000000), text: z.string().max(20000) }).refine(value => value.end > value.start)).max(1000);
const relocationSourceSchema = z.object({
  recordId: z.string().regex(/^[0-9a-f]{64}$/), snapshotId: z.string().regex(/^[0-9a-f]{64}$/),
  resultId: z.string().uuid(), sourceText: z.string().max(20000),
  method: z.enum(['exact', 'context', 'manual']),
}).strict();
export const readingMarkSchema = z.object({ id: z.string().uuid(), sourceText: z.string().min(1).max(20000), page: z.number().int().min(1).max(100000), sourceRanges: sourceRangesSchema.optional(), relocatedFrom: relocationSourceSchema.optional() });

export const readingCardSchema = z.object({
  mode: z.literal('ask').optional(),
  sourceReference: readingReferenceSchema.optional(),
  sourceRanges: sourceRangesSchema.optional(),
  relocatedFrom: relocationSourceSchema.optional(),
  id: z.string().uuid(), createdAt: z.string().datetime().default(() => new Date().toISOString()), question: z.string().max(12000),
  referenceAnswer: z.string().max(20000), sourceText: z.string().max(20000),
  page: z.number().int().min(1).max(100000), top: z.number().finite().min(0).max(100000),
  answer: z.string().max(20000), submitted: z.boolean(), showReference: z.boolean(),
  favorite: z.boolean(), closed: z.boolean(),
});
export const readingStateSchema = z.object({
  identity: z.object({
    documentId: z.string().regex(/^[0-9a-f]{64}$/),
    contentVersionId: z.string().uuid(),
    previousRecordId: z.string().regex(/^[0-9a-f]{64}$/).optional(),
  }).strict().optional(),
  syncMode: z.enum(['local', 'progress', 'full']).optional(),
  marks: z.array(readingMarkSchema).max(readingConfig.maxMarks).optional(),
  cards: z.array(readingCardSchema).max(readingConfig.maxCards),
  currentPage: z.number().int().min(1).max(100000),
  scale: z.number().finite().min(.75).max(2.5),
}).superRefine((state, context) => {
  for (const card of state.cards) if (card.mode !== 'ask' && !card.question.trim()) context.addIssue({ code: z.ZodIssueCode.custom, message: 'Question is required' });
  if (new Set(state.marks?.map(mark => mark.id)).size !== (state.marks?.length || 0)) context.addIssue({ code: z.ZodIssueCode.custom, message: 'Duplicate mark IDs' });
  if (new Set(state.cards.map(card => card.id)).size !== state.cards.length) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: 'Duplicate card IDs' });
  }
});
export type ReadingCard = z.infer<typeof readingCardSchema>;
export type ReadingState = z.infer<typeof readingStateSchema>;
export type ReadingDocument = {
  id: string; title: string; fingerprint: string; storageKey?: string | null; format: ReadingFormat;
  revision: number; contentVersionId?: string; import?: ReadingImportSummary; state: ReadingState;
};
export const emptyReadingState = (): ReadingState => ({ cards: [], currentPage: 1, scale: 1.25 });
