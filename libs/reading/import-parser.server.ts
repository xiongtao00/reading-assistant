import { spawn } from 'node:child_process';
import path from 'node:path';
import type { ReadingFileFormat } from '../../config/reading';
import { parseReadableDocument, type ReadableContent } from './text-parser';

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

/** Existing adapters share the same normalized output; future formats plug in here. */
export async function parseReadingImport(bytes: Uint8Array, format: ReadingFileFormat, name: string): Promise<ReadableContent> {
  if (format !== 'pdf') return parseReadableDocument(bytes, format, name.replace(/\.[^.]+$/, ''));
  const parsed = await extractPdfInNode(bytes);
  return { title: name, blocks: parsed.paragraphs.map(paragraph => ({ id: paragraph.id, text: paragraph.text, kind: 'paragraph', page: paragraph.locator.page })) };
}
