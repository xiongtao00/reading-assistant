import { readingConfig, readingFormat, type ReadingFileFormat } from '../../config/reading';
import { ReadingParseError, validateReadableContent, type ReadableContent } from './content';
import type { ReadingImportSnapshot } from './import-model';

export async function localContentFingerprint(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes).buffer);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function parseLocalPdf(bytes: Uint8Array, title: string): Promise<ReadableContent> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = '/pdf/pdf.worker.min.mjs';
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false });
  try {
    const pdf = await task.promise;
    const blocks: ReadableContent['blocks'] = [];
    let characters = 0;
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      try {
        const content = await page.getTextContent();
        let text = '';
        const append = () => {
          if (!text.trim()) return;
          blocks.push({ id: `p-${blocks.length + 1}`, kind: 'paragraph', text: text.trim(), page: number });
          text = '';
          if (blocks.length > readingConfig.maxParagraphs) throw new ReadingParseError('text_too_large');
        };
        for (const item of content.items) {
          if (!('str' in item)) continue;
          characters += item.str.length;
          if (characters > readingConfig.maxTextCharacters) throw new ReadingParseError('text_too_large');
          text += `${text ? ' ' : ''}${item.str}`;
          if (item.hasEOL) append();
        }
        append();
      } finally { page.cleanup(); }
    }
    // Image-only PDFs remain viewable; no OCR or network fallback is implied.
    return blocks.length ? validateReadableContent({ title, blocks }) : { title, blocks: [] };
  } finally { await task.destroy(); }
}

/** Parses original bytes on the device. This module never calls an API. */
export async function parseLocalReadingFile(file: File): Promise<{ fingerprint: string; format: ReadingFileFormat; content: ReadableContent }> {
  const format = readingFormat(file.name);
  if (!format) throw new Error('unsupported_format');
  if (file.size > readingConfig.maxFileBytes) throw new Error('file_too_large');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const fingerprint = await localContentFingerprint(bytes);
  const content = format === 'pdf' ? await parseLocalPdf(bytes, file.name) :
    (await import('./text-parser')).parseReadableDocument(bytes, format, file.name.replace(/\.[^.]+$/, ''));
  return { fingerprint, format, content };
}

export async function createLocalReadingSnapshot(documentId: string, file: File, parsed: Awaited<ReturnType<typeof parseLocalReadingFile>>): Promise<ReadingImportSnapshot> {
  const { content, fingerprint, format } = parsed;
  const resources = await Promise.all(Object.entries(content.assets || {}).map(async ([path, asset]) => ({
    path, mediaType: asset.type, byteLength: asset.bytes.byteLength, fingerprint: await localContentFingerprint(asset.bytes),
  })));
  const data = {
    documentId, modelVersion: 1 as const, parser: { id: `reading-${format}`, version: '1' },
    source: { kind: 'file' as const, name: file.name, format, fingerprint, mediaType: file.type || 'application/octet-stream', byteLength: file.size },
    content: { title: content.title, blocks: content.blocks, ...(content.imageSources ? { imageSources: content.imageSources } : {}) }, resources,
  };
  const snapshotId = await localContentFingerprint(new TextEncoder().encode(JSON.stringify(data)));
  return { ...data, snapshotId, createdAt: new Date().toISOString() };
}
