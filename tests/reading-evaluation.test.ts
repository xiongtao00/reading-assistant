import { describe, expect, it } from "vitest";
import { evaluateRequestSchema } from "../libs/reading/schemas";

describe("reading evaluation contract", () => {
  it("requires an answer and at least one source paragraph", () => {
    expect(evaluateRequestSchema.safeParse({ question: "问题", answer: "", paragraphs: [] }).success).toBe(false);
    expect(evaluateRequestSchema.safeParse({ question: "问题", answer: "我的回答", paragraphs: [{ id: "p1", text: "原文内容" }] }).success).toBe(true);
  });
});
