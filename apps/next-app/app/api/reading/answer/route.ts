import { z } from 'zod';
import { answerReadingQuestion, ReadingAnswerError } from '@libs/reading/answer.server';
import { allowReadingWrite, readingJson, readingOwner, requireReadingAccount } from '@/components/reading/server-owner';
export const runtime = 'nodejs';
const schema = z.object({ documentId: z.string().regex(/^[0-9a-f]{64}$/), cardId: z.string().uuid() });
export async function POST(request: Request) {
  if (!allowReadingWrite(request)) return readingJson({ code: 'forbidden' }, 403);
  const loginRequired = await requireReadingAccount(request);
  if (loginRequired) return loginRequired;
  try {
    if (Number(request.headers.get('content-length')) > 2048) return readingJson({ code: 'invalid_request' }, 400);
    const reader = request.body?.getReader(); if (!reader) return readingJson({ code: 'invalid_request' }, 400);
    const chunks: Uint8Array[] = []; let size = 0;
    for (;;) { const part = await reader.read(); if (part.done) break; size += part.value.length; if (size > 2048) { await reader.cancel(); return readingJson({ code: 'invalid_request' }, 400); } chunks.push(part.value); }
    const data = schema.safeParse(JSON.parse(Buffer.concat(chunks).toString('utf8')));
    if (!data.success) return readingJson({ code: 'invalid_request' }, 400);
    const owner = await readingOwner(request);
    return readingJson({ answer: await answerReadingQuestion(owner.id, data.data.documentId, data.data.cardId, request.signal) });
  } catch (error) {
    if (request.signal.aborted) return readingJson({ code: 'cancelled' }, 499);
    if (error instanceof SyntaxError) return readingJson({ code: 'invalid_request' }, 400);
    if (error instanceof ReadingAnswerError) return readingJson({ code: error.code }, error.code === 'not_found' ? 404 : error.code === 'already_answered' ? 409 : error.code === 'busy' ? 429 : error.code === 'invalid_question' ? 400 : 503);
    return readingJson({ code: 'answer_failed' }, 503);
  }
}
