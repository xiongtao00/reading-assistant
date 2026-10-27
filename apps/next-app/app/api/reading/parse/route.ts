import { parseEpub, parsePlainPdfText } from "@libs/reading/parser";
import { documentId, fileFingerprint, getReadingDocument, openReadingDocument } from "@libs/reading/documents";
import { readingConfig } from "@libs/reading/session";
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
    try { const form = await request.formData(); const value = form.get("file"); if (!(value instanceof File)) return Response.json({ code: "file_required", message: "请选择 PDF 或 EPUB 文件。" }, { status: 400 }); file = value; }
    catch (error) { console.error("reading upload multipart parse failed", { contentType, error }); return Response.json({ code: "invalid_multipart", message: "上传请求格式无效，请重新选择文件后再试。" }, { status: 400 }); }
  } else {
    const name = decodeURIComponent(request.headers.get("x-file-name") || "未命名文件");
    file = new File([await request.arrayBuffer()], name, { type: contentType });
  }
  const name = file.name || "未命名文件";
  const ext = name.split(".").pop()?.toLowerCase();
  if (ext !== "pdf" && ext !== "epub") return Response.json({ code: "unsupported_format", message: "仅支持 PDF 和 EPUB。" }, { status: 415 });
  if (file.size > readingConfig.maxFileBytes) return Response.json({ code: "file_too_large", message: "文件不能超过 50MB。" }, { status: 413 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const owner = await readingOwner(request);
  const fingerprint = fileFingerprint(bytes);
  const existing = await getReadingDocument(owner.id, documentId(owner.id, fingerprint));
  if (existing) return readingJson({ status: "ready", document: existing, scope: owner.scope });
  const document = ext === "epub" ? parseEpub(bytes, name.replace(/\.epub$/i, "")) : { title: name.replace(/\.pdf$/i, ""), ...(await extractPdfInNode(bytes)) };
  if (!document.paragraphs.length) return Response.json({ code: "no_text", message: "文件中没有可提取的文本，请确认不是扫描件。" }, { status: 422 });
  const saved = await openReadingDocument(owner.id, fingerprint, name, ext);
  return readingJson({ status: "ready", document: saved, scope: owner.scope });
  } catch (error) {
    console.error("reading open failed", error);
    return readingJson({ code: "open_failed" }, 503);
  }
}
