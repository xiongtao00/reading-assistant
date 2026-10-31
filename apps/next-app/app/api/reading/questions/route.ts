import { z } from "zod";
import { generateReadingQuestions } from '@libs/reading/questions.server';
import { allowReadingWrite, readingJson, requireReadingAccount } from '@/components/reading/server-owner';

export const runtime = "nodejs";
const requestSchema = z.object({ text: z.string().min(20).max(12000), count: z.number().int().min(1).max(3).default(3), difficulty: z.enum(["basic", "deep", "critical"]).default("deep") });

export async function POST(request: Request) {
  if (!allowReadingWrite(request)) return readingJson({ code: "forbidden" }, 403);
  const loginRequired = await requireReadingAccount(request);
  if (loginRequired) return loginRequired;
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ code: "invalid_request", message: "请先选择至少一段文字。" }, { status: 400 });
  const { text, count, difficulty } = parsed.data;
  return readingJson(await generateReadingQuestions(text, count, difficulty));
}
