import { parseReadableDocument, ReadingParseError } from "@libs/reading/text-parser";
import { documentId, fileFingerprint, getReadingDocument, openReadingDocument } from "@libs/reading/documents";
import { readingConfig, readingFormat } from "@libs/reading/session";
import { readingOwner, allowReadingWrite, readingJson } from "@/components/reading/server-owner";
import { spawn } from "node:child_process";
import path from "node:path";

export const runtime = "nodejs";

function extractPdfInNode(buffer: Uint8Array): Promise<{ paragraphs: Array<{ id: string; text: string; locator: { page: number; y?: number } }> }> {
  return new Promise((resolve, reject) => {
    const scriptPath = path.resolve(process.cwd(), "../../scripts/extract-pdf.mjs");
    const child = spawn(process.execPath, [scriptPath], { stdio: ["pipe", "pipe", "pipe"] });
    const stdout: Buffer[] = []; const stderr: Buffer[] = [];
    child.stdout.on("data", (chunk) => stdout.push(chunk)); child.stderr.on("data", (chunk) => stderr.push(chunk));
    const timeout = setTimeout(() => { child.kill(); reject(new Error("PDF parsing timed out")); }, 60000);
    child.on("error", (error) => { clearTimeout(timeout); reject(error); });
    child.on("close", (code) => {
      clearTimeout(timeout);
      if (code !== 0) return reject(new Error(Buffer.concat(stderr).toString() || `PDF parser exited ${code}`));
      try { resolve(JSON.parse(Buffer.concat(stdout).toString())); }
      catch { reject(new Error("PDF parser returned invalid JSON")); }
    });
    child.stdin.on("error", () => undefined);
    child.stdin.end(buffer);
  });
}

export async function POST(request: Request) {
  if (!allowReadingWrite(request)) return readingJson({ code: "forbidden" }, 403);
  try {
  if (Number(request.headers.get("content-length")) > readingConfig.maxFileBytes + 1024 * 1024) return readingJson({ code: "file_too_large" }, 413);
  const contentType = request.headers.get("content-type") || "";
  let file: File;
  if (contentType.toLowerCase().includes("multipart/form-data")) {
    try { const form = await request.formData(); const value = form.get("file"); if (!(value instanceof File)) return readingJson({ code: "file_required" }, 400); file = value; }
    catch (error) { console.error("reading upload multipart parse failed", { contentType, error }); return readingJson({ code: "invalid_multipart" }, 400); }
  } else {
    const name = decodeURIComponent(request.headers.get("x-file-name") || "未命名文件");
    file = new File([await request.arrayBuffer()], name, { type: contentType });
  }
  const name = file.name || "未命名文件";
  const format = readingFormat(name);
  if (!format) return readingJson({ code: "unsupported_format" }, 415);
  if (file.size > readingConfig.maxFileBytes) return readingJson({ code: "file_too_large" }, 413);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const owner = await readingOwner(request);
  const fingerprint = fileFingerprint(bytes);
  const existing = await getReadingDocument(owner.id, documentId(owner.id, fingerprint, format));
  if (existing && format === "pdf") return readingJson({ status: "ready", document: existing, scope: owner.scope });
  const hasText = format === "pdf" ? (await extractPdfInNode(bytes)).paragraphs.length > 0 : parseReadableDocument(bytes, format, name).blocks.length > 0;
  if (!hasText) return readingJson({ code: "no_text" }, 422);
  const saved = await openReadingDocument(owner.id, fingerprint, name, format);
  return readingJson({ status: "ready", document: saved, scope: owner.scope });
  } catch (error) {
    if (error instanceof ReadingParseError) return readingJson({ code: error.code }, 422);
    console.error("reading open failed", error);
    return readingJson({ code: "open_failed" }, 503);
  }
}
