import { listCards, saveCard } from "@libs/reading/store";
export const runtime = "nodejs";
export async function GET() { return Response.json({ cards: await listCards() }); }
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  if (!body?.bookId || !body?.question || body.answer === undefined || !body?.evaluation) return Response.json({ code: "invalid_request", message: "卡片信息不完整。" }, { status: 400 });
  return Response.json({ card: await saveCard({ bookId: body.bookId, question: body.question, answer: body.answer, evaluation: body.evaluation, favorite: body.favorite !== false }) });
}
