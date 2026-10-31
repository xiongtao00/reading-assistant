import { createReadingImportSnapshot, getReadingImport, saveReadingImport } from '@libs/reading/imports';
import { ReadingParseError } from "@libs/reading/text-parser";
import { documentId, fileFingerprint, findReadingDocumentByFingerprint, getReadingDocument, openReadingDocument, setReadingStorageKey } from "@libs/reading/documents";
import { emptyReadingState, readingConfig, readingFormat } from "@libs/reading/session";
import { readingOwner, allowReadingWrite, readingJson } from "@/components/reading/server-owner";
import { parseReadingImport } from "@libs/reading/import-parser.server";
import { ensureReadingVersion } from '@libs/reading/versions.server';

export const runtime = "nodejs";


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
  if (request.headers.get('x-reading-guest-only') === '1' && owner.scope !== 'guest') return readingJson({ code: 'account_changed' }, 409);
  const fingerprint = fileFingerprint(bytes);
  if (owner.scope === 'guest') {
    const content = await parseReadingImport(bytes, format, name);
    if (!content.blocks.length) return readingJson({ code: 'no_text' }, 422);
    const id = documentId(owner.id, fingerprint, format);
    const snapshot = createReadingImportSnapshot(id, { kind: 'file', name, format, fingerprint, mediaType: file.type || 'application/octet-stream', byteLength: file.size }, content);
    return readingJson({ status: 'ready', scope: 'guest', document: { id, title: name, fingerprint, format, revision: 0, state: emptyReadingState(), import: { snapshotId: snapshot.snapshotId, modelVersion: snapshot.modelVersion, parser: snapshot.parser } }, snapshot });
  }
  const existing = await findReadingDocumentByFingerprint(owner.id, fingerprint, format) || await getReadingDocument(owner.id, documentId(owner.id, fingerprint, format));
  const snapshot = existing && await getReadingImport(owner.id, existing.id);
  if (snapshot) return readingJson({ status: "ready", document: existing, snapshot, scope: owner.scope });
  const content = await parseReadingImport(bytes, format, name);
  if (!content.blocks.length) return readingJson({ code: "no_text" }, 422);
  const saved = await openReadingDocument(owner.id, fingerprint, name, format);
  if (owner.scope === 'account' && saved.state.syncMode === 'full' && !saved.storageKey) {
    const { storage } = await import('@libs/storage');
    const upload = await storage.uploadFile({ file: Buffer.from(bytes), fileName: fingerprint, contentType: file.type || 'application/octet-stream', folder: `reading/${owner.id}/${saved.id}` });
    await setReadingStorageKey(owner.id, saved.id, upload.key);
  }
  const source = { kind: 'file' as const, name, format, fingerprint, mediaType: file.type || 'application/octet-stream', byteLength: file.size };
  const imported = owner.scope === 'account' && saved.state.syncMode === 'local'
    ? createReadingImportSnapshot(saved.id, source, content)
    : await saveReadingImport(owner.id, saved.id, source, content);
  const version = owner.scope === 'account' && saved.state.syncMode !== 'local'
    ? await ensureReadingVersion(owner.id, saved.id, fingerprint) : null;
  const document = { ...saved, ...(version ? { contentVersionId: version.id } : {}), import: { snapshotId: imported.snapshotId, modelVersion: imported.modelVersion, parser: imported.parser } };
  return readingJson({ status: "ready", document, snapshot: imported, scope: owner.scope });
  } catch (error) {
    if (error instanceof ReadingParseError) return readingJson({ code: error.code }, 422);
    console.error("reading open failed", error);
    return readingJson({ code: "open_failed" }, 503);
  }
}
