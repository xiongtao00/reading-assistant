import { unzipSync, strFromU8 } from "fflate";
import type { ReadingParagraph } from "./schemas";
import { inflateSync, inflateRawSync } from "node:zlib";

export type ParsedDocument = { title: string; paragraphs: ReadingParagraph[] };

function cleanHtml(html: string) {
  return html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
}

export function parseEpub(buffer: Uint8Array, fallbackTitle = "未命名 EPUB"): ParsedDocument {
  const files = unzipSync(buffer);
  const paragraphs: ReadingParagraph[] = [];
  let index = 0;
  for (const [name, data] of Object.entries(files)) {
    if (!/\.(xhtml|html?|xml)$/i.test(name) || /container|toc|nav/i.test(name)) continue;
    const text = cleanHtml(strFromU8(data));
    if (text.length < 20) continue;
    for (const part of text.split(/(?<=[。！？.!?])\s+/).map((item) => item.trim()).filter((item) => item.length > 20)) {
      paragraphs.push({ id: `p-${index++}`, text: part, locator: { href: name } });
    }
  }
  return { title: fallbackTitle, paragraphs };
}

export async function parsePlainPdfText(buffer: Uint8Array, fallbackTitle = "未命名 PDF"): Promise<ParsedDocument> {
  // Keep server parsing worker-free. The browser's native viewer handles PDF rendering;
  // this lightweight extractor covers common text-based PDFs without bundling PDF.js.
  const raw = new TextDecoder("latin1").decode(buffer);
  const chunks: string[] = [raw];
  const streamPattern = /\/FlateDecode[\s\S]*?stream\r?\n/g;
  let streamMatch: RegExpExecArray | null;
  while ((streamMatch = streamPattern.exec(raw))) {
    const start = streamMatch.index + streamMatch[0].length;
    const end = raw.indexOf("endstream", start);
    if (end < 0) continue;
    const compressed = buffer.subarray(start, end);
    try { chunks.push(new TextDecoder("latin1").decode(inflateSync(compressed))); }
    catch { try { chunks.push(new TextDecoder("latin1").decode(inflateRawSync(compressed))); } catch { /* ignore non-text streams */ } }
  }
  const strings = chunks.flatMap((chunk) => [...chunk.matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*T[Jj]/g)].map((match) => match[1].replace(/\\([\\()\\\\])/g, "$1")));
  const text = strings.join(" ").replace(/\s+/g, " ").trim();
  const paragraphs: ReadingParagraph[] = [];
  let index = 0;
  for (const part of text.split(/(?<=[。！？.!?])\s+/).map((item) => item.trim()).filter((item) => item.length > 20)) {
    paragraphs.push({ id: `p-${index++}`, text: part, locator: { page: 1 } });
  }
  return { title: fallbackTitle, paragraphs };
}
