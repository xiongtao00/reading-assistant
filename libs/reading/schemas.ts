import { z } from "zod";

export const paragraphSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
  locator: z.object({ page: z.number().int().positive().optional(), href: z.string().optional() }).optional(),
});

export const evaluateRequestSchema = z.object({
  question: z.string().min(1).max(2000),
  answer: z.string().min(1).max(10000),
  paragraphs: z.array(paragraphSchema).min(1).max(20),
});

export type ReadingParagraph = z.infer<typeof paragraphSchema>;
