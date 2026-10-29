import { readingReferenceSchema, type ReadingImportSummary } from './import-model';
import type { ReadingFormat } from '../../config/reading';
import { z } from 'zod';
import { readingConfig } from '../../config/reading';
export { readingConfig };
export { readingFileAccept, readingFormat } from '../../config/reading';

export const readingCardSchema = z.object({
  sourceReference: readingReferenceSchema.optional(),
  sourceRanges: z.array(z.object({ page: z.number().int().min(1).max(100000), start: z.number().int().min(0).max(2000000), end: z.number().int().min(1).max(2000000), text: z.string().max(20000) }).refine(value => value.end > value.start)).max(1000).optional(),
  id: z.string().uuid(), createdAt: z.string().datetime().default(() => new Date().toISOString()), question: z.string().min(1).max(12000),
  referenceAnswer: z.string().max(20000), sourceText: z.string().max(20000),
  page: z.number().int().min(1).max(100000), top: z.number().finite().min(0).max(100000),
  answer: z.string().max(20000), submitted: z.boolean(), showReference: z.boolean(),
  favorite: z.boolean(), closed: z.boolean(),
});
export const readingStateSchema = z.object({
  cards: z.array(readingCardSchema).max(readingConfig.maxCards),
  currentPage: z.number().int().min(1).max(100000),
  scale: z.number().finite().min(.75).max(2.5),
}).superRefine((state, context) => {
  if (new Set(state.cards.map(card => card.id)).size !== state.cards.length) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: 'Duplicate card IDs' });
  }
});
export type ReadingCard = z.infer<typeof readingCardSchema>;
export type ReadingState = z.infer<typeof readingStateSchema>;
export type ReadingDocument = {
  id: string; title: string; fingerprint: string; format: ReadingFormat;
  revision: number; import?: ReadingImportSummary; state: ReadingState;
};
export const emptyReadingState = (): ReadingState => ({ cards: [], currentPage: 1, scale: 1.25 });
