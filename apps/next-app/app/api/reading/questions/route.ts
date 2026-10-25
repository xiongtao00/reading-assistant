import { z } from "zod";

export const runtime = "nodejs";
const requestSchema = z.object({ text: z.string().min(20).max(12000), count: z.number().int().min(1).max(3).default(3), difficulty: z.enum(["basic", "deep", "critical"]).default("deep") });

export async function POST(request: Request) {
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ code: "invalid_request", message: "请先选择至少一段文字。" }, { status: 400 });
  const { text, count, difficulty } = parsed.data;
  const key = process.env.LLM_API_KEY || process.env.OPENAI_API_KEY;
  if (key) {
    try {
      const endpoint = `${process.env.LLM_BASE_URL || process.env.OPENAI_BASE_URL || "https://api.openai.com/v1"}/chat/completions`;
      const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` }, body: JSON.stringify({ model: process.env.LLM_MODEL_ID || process.env.OPENAI_MODEL || "gpt-4o-mini", temperature: 0.4, response_format: { type: "json_object" }, messages: [{ role: "system", content: "你是阅读教练。只根据用户选中的原文生成帮助主动回忆的问题，并为每个问题给出参考答案。返回 JSON：{questions:[{question:string,type:understanding|deep|critical,referenceAnswer:string}]}。不要使用原文之外的信息。" }, { role: "user", content: JSON.stringify({ count, difficulty, selectedText: text }) }] }) });
      if (!response.ok) throw new Error(`LLM request failed: ${response.status}`);
      const data = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
      const content = data.choices?.[0]?.message?.content;
      if (!content) throw new Error("LLM returned empty content");
      const result = JSON.parse(content);
      if (!Array.isArray(result.questions) || !result.questions.length) throw new Error("LLM returned invalid questions");
      return Response.json({ ...result, provider: process.env.LLM_API_KEY ? "deepseek" : "openai" });
    } catch (error) { console.error("question generation failed; using fallback", error); }
  }
  return Response.json({ questions: Array.from({ length: count }, (_, index) => ({ question: index === 0 ? "这段文字最重要的观点是什么？请用自己的话解释。" : index === 1 ? "作者用什么理由或证据支持这个观点？" : "这段内容与你已有的理解有什么联系？", referenceAnswer: text, type: difficulty === "critical" ? "critical" : "deep" })), provider: "local-fallback" });
}
