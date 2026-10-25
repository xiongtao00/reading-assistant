import { describe, expect, it } from "vitest";
import { parsePlainPdfText } from "../libs/reading/parser";

describe("reading parser", () => {
  it("returns no paragraphs for unsupported PDF byte content", async () => {
    const result = await parsePlainPdfText(new TextEncoder().encode("not a pdf"));
    expect(result.paragraphs).toHaveLength(0);
  });
});
