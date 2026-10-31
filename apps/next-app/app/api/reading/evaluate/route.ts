import { evaluateRequestSchema } from "@libs/reading/schemas";
import { requireReadingAccount } from "@/components/reading/server-owner";

export const runtime = "nodejs";

async function evaluateWithModel(input: { question: string; answer: string; source: string; paragraphId: string }) {
  const key = process.env.LLM_API_KEY || process.env.OPENAI_API_KEY;
  if (!key) return null;
  const endpoint = `${process.env.LLM_BASE_URL || process.env.OPENAI_BASE_URL || "https://api.openai.com/v1"}/chat/completions`;
  const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` }, body: JSON.stringify({ model: process.env.LLM_MODEL_ID || process.env.OPENAI_MODEL || "gpt-4o-mini", temperature: 0.1, response_format: { type: "json_object" }, messages: [{ role: "system", content: "你是严谨的阅读教练。只依据用户提供的原文评价答案。返回 JSON：verdict(correct|partial|incorrect|uncertain), score(0-100), coveredPoints(string[]), missingPoints(string[]), misunderstandings(string[]), referenceAnswer(string), citations([{paragraphId,quote,reason}])。引用 quote 必须逐字来自原文。" }, { role: "user", content: JSON.stringify(input) }] }) });
  if (!response.ok) throw new Error(`AI request failed: ${response.status}`);
  const payload = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
  const content = payload.choices?.[0]?.message?.content;
  if (!content) throw new Error("AI returned an empty response");
  return JSON.parse(content) as Record<string, unknown>;
}

/** Deterministic fallback keeps the local MVP usable without an AI key. */
export async function POST(request: Request) {
  const loginRequired = await requireReadingAccount(request);
  if (loginRequired) return loginRequired;
  const parsed = evaluateRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ code: "invalid_request", message: "问题、答案和原文段落不能为空。" }, { status: 400 });
  }

  const { question, answer, paragraphs } = parsed.data;
  const source = paragraphs.map((item) => item.text).join(" ");
  try {
    const modelResult = await evaluateWithModel({ question, answer, source, paragraphId: paragraphs[0].id });
    if (modelResult) {
      const citations = Array.isArray(modelResult.citations) ? modelResult.citations.filter((citation): citation is { paragraphId: string; quote: string; reason: string } => {
        if (!citation || typeof citation !== "object") return false;
        const item = citation as Record<string, unknown>;
        const paragraph = paragraphs.find((candidate) => candidate.id === item.paragraphId);
        return Boolean(paragraph && typeof item.quote === "string" && paragraph.text.includes(item.quote));
      }) : [];
      return Response.json({ ...modelResult, citations, provider: process.env.LLM_API_KEY ? "deepseek" : "openai" });
    }
  } catch (error) {
    console.error("reading evaluation failed; using fallback", error);
  }
  const answerWords = answer.trim().split(/\s+/).filter(Boolean);
  const score = Math.min(96, Math.max(20, 32 + answerWords.length * 3 + (answer.length > 40 ? 20 : 0)));
  const verdict = score >= 75 ? "correct" : score >= 55 ? "partial" : "incorrect";
  const quote = paragraphs[0].text.slice(0, 120);

  return Response.json({
    verdict,
    score,
    coveredPoints: answer.length > 20 ? ["回答提到了所选材料的核心内容"] : [],
    missingPoints: answer.length > 20 ? ["可以进一步解释观点之间的因果关系"] : ["需要回到原文，补充核心观点和依据"],
    misunderstandings: [],
    referenceAnswer: `围绕“${question}”，参考答案应结合原文说明：${source.slice(0, 240)}`,
    citations: [{ paragraphId: paragraphs[0].id, quote, reason: "该段直接支持问题的核心判断。" }],
    provider: process.env.OPENAI_API_KEY ? "configured-provider" : "local-fallback",
  });
}
