import { referenceFor, type ReadingImportSnapshot } from './import-model';
import { ReadingAutosave, type ReadingView } from './autosave';
import { cacheReadingFile, loadCachedFile, readCachedWorkspace, removeCachedFile, writeCachedWorkspace } from './file-cache';
import { readingImageType, resolveReadingImagePath } from './images';
import { readingConfig, readingFormat } from './session';
import type { CachedReadingResource } from './file-cache';
import type { ReadableContent } from './text-parser';
import type { ReadingCard, ReadingDocument, ReadingState } from './session';

type Scope = 'guest' | 'account';
type WorkspaceError = 'folderTooLarge' | 'folderNoMarkdown' | 'unsupportedFormat' | 'fileTooLarge' | 'invalidFile' | 'noText' | 'textTooLarge' | 'unsupportedEncoding' | 'openFailed' | 'restoreFailed' | 'closeFailed' | 'closeCacheFailed' | 'generateFailed';
export type ReadingFileView = {
  id: string; name: string; url: string; content?: ReadableContent; reading: ReadingView; scope: Scope;
  selectedText: string; selectionTop: number; selectionPage: number; generating: boolean; error: 'generateFailed' | null; cacheWarning: boolean; restored: boolean;
};
export type WorkspaceView = { files: ReadingFileView[]; activeId: string | null; busy: boolean; error: WorkspaceError | null; restoreFailed: boolean };
type ManagedFile = { view: ReadingFileView; session: ReadingAutosave; cacheId: string | null; generation: number };
export const emptyWorkspace = (): WorkspaceView => ({ files: [], activeId: null, busy: false, error: null, restoreFailed: false });

/** One autosave queue and selection per open document; only the active document is rendered. */
export class ReadingWorkspace {
  private files = new Map<string, ManagedFile>();
  private activeId: string | null = null;
  private cachedOrder: string[] = [];
  private busy = false;
  private error: WorkspaceError | null = null;
  private restoreFailed = false;
  private operation = 0;
  private disposed = false;
  constructor(private publish: (view: WorkspaceView) => void) {}
  get active() { return this.activeId ? this.files.get(this.activeId) : undefined; }
  get dirty() { return [...this.files.values()].some(file => file.session.dirty); }
  private emit() {
    if (!this.disposed) this.publish({ files: [...this.files.values()].map(file => ({ ...file.view })), activeId: this.activeId, busy: this.busy, error: this.error, restoreFailed: this.restoreFailed });
  }
  private current(token: number) { return !this.disposed && token === this.operation; }
  private persist() {
    writeCachedWorkspace({ ids: this.cachedOrder, activeId: this.active?.cacheId || null });
  }
  select(id: string) {
    if (this.busy || !this.files.has(id)) return;
    if (this.activeId !== id) void this.active?.session.flush();
    this.activeId = id; this.error = null;
    try { this.persist(); } catch { this.files.get(id)!.view.cacheWarning = true; }
    this.emit();
  }
  private add(document: ReadingDocument, file: File, scope: Scope, cacheId: string | null, restored: boolean, content?: ReadableContent) {
    let managed: ManagedFile | undefined;
    let latest!: ReadingView;
    const session = new ReadingAutosave(document, reading => {
      latest = reading;
      if (managed && this.files.get(document.id) === managed) { managed.view.reading = reading; this.emit(); }
    });
    managed = {
      session, cacheId, generation: 0,
      view: { id: document.id, name: file.name, url: URL.createObjectURL(file), content, reading: latest, scope,
        selectedText: '', selectionTop: 16, selectionPage: 1, generating: false, error: null, cacheWarning: !cacheId,
        restored: restored || document.revision > 0 || latest.document.state.cards.length > 0 },
    };
    this.files.set(document.id, managed);
    return managed;
  }
  private async readContent(file: File, document: ReadingDocument, resources: CachedReadingResource[] = [], path = file.name, snapshot?: ReadingImportSnapshot | null) {
    if (document.import && (!snapshot || snapshot.snapshotId !== document.import.snapshotId || snapshot.documentId !== document.id || snapshot.modelVersion !== 1)) throw new Error('Import snapshot unavailable');
    const { parseReadableDocument } = await import('./text-parser');
    let content: ReadableContent;
    if (snapshot && document.format !== 'epub' && document.format !== 'docx') content = structuredClone(snapshot.content);
    else {
      try { content = parseReadableDocument(new Uint8Array(await file.arrayBuffer()), document.format as Exclude<ReadingDocument['format'], 'pdf'>, file.name.replace(/\.[^.]+$/, '')); }
      catch (error) { if (!snapshot) throw error; content = structuredClone(snapshot.content); }
    }
    if (document.format === 'markdown') {
      content.basePath = path;
      const available = new Map(resources.map(resource => [resource.path, resource]));
      content.assets = {};
      for (const src of content.imageSources || []) {
        const resolved = resolveReadingImagePath(path, src);
        const resource = resolved ? available.get(resolved) : undefined;
        if (resource && resolved && !content.assets[resolved]) content.assets[resolved] = { type: resource.type, bytes: new Uint8Array(await resource.blob.arrayBuffer()) };
      }
    }
    // Hydrate images from the original file, but use the persisted text and locators.
    return snapshot ? { ...content, ...snapshot.content } : content;
  }
  async openFolder(files: File[]) {
    const documents = files.filter(file => readingFormat(file.name) === 'markdown');
    if (!documents.length) { this.error = 'folderNoMarkdown'; this.emit(); return; }
    const images = files.filter(file => readingImageType(file.name));
    if (images.reduce((sum, file) => sum + file.size, 0) > readingConfig.maxExpandedBytes) { this.error = 'folderTooLarge'; this.emit(); return; }
    await this.open(documents, images.map(file => ({ path: file.webkitRelativePath || file.name, blob: file, type: readingImageType(file.name)! })));
  }
  async open(files: File[], resources: CachedReadingResource[] = []) {
    if (!files.length || this.disposed) return;
    const token = ++this.operation;
    this.busy = true; this.error = null; this.emit();
    try {
      for (const file of files) {
        if (!this.current(token)) return;
        try {
          const response = await fetch('/api/reading/parse', { method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name) }, body: file });
          if (!response.ok) {
            const code = (await response.json().catch(() => ({}))).code;
            const errors: Record<string, WorkspaceError> = { unsupported_format: 'unsupportedFormat', file_too_large: 'fileTooLarge', invalid_file: 'invalidFile', no_text: 'noText', text_too_large: 'textTooLarge', unsupported_encoding: 'unsupportedEncoding' };
            if (this.current(token)) this.error = errors[code] || 'openFailed';
            continue;
          }
          const data = await response.json() as { document: ReadingDocument; scope: Scope; snapshot?: ReadingImportSnapshot | null };
          if (!this.current(token)) return;
          // Content identity, not filename, determines whether this is already open.
          const existing = this.files.get(data.document.id);
          if (existing && !resources.length) { this.activeId = data.document.id; continue; }
          const path = file.webkitRelativePath || file.name;
          const content = data.document.format === 'pdf' ? undefined : await this.readContent(file, data.document, resources, path, data.snapshot);
          if (!this.current(token)) return;
          let cacheId: string | null = null;
          try { cacheId = await cacheReadingFile(file, data.document.id, { path, resources: resources.filter(resource => content?.assets?.[resource.path]) }); } catch { /* Reading remains available without a file cache. */ }
          if (!this.current(token)) { if (cacheId) void removeCachedFile(cacheId).catch(() => {}); return; }
          if (existing) {
            const previousCacheId = existing.cacheId;
            existing.view.content = content; existing.view.cacheWarning = !cacheId;
            if (cacheId) {
              existing.cacheId = cacheId;
              this.cachedOrder = this.cachedOrder.map(id => id === previousCacheId ? cacheId! : id);
              if (!previousCacheId) this.cachedOrder.push(cacheId);
              this.persist();
              if (previousCacheId) void removeCachedFile(previousCacheId).catch(() => {});
            }
            this.activeId = existing.view.id; this.emit(); continue;
          }
          const managed = this.add(data.document, file, data.scope, cacheId, false, content);
          if (cacheId) this.cachedOrder.push(cacheId);
          this.activeId = managed.view.id;
          try { this.persist(); } catch { managed.view.cacheWarning = true; }
          this.emit();
        } catch { if (this.current(token)) this.error = 'openFailed'; }
      }
      try { this.persist(); } catch { if (this.active) this.active.view.cacheWarning = true; }
    } finally { if (this.current(token)) { this.busy = false; this.emit(); } }
  }
  async restore() {
    if (this.disposed) return;
    const token = ++this.operation;
    this.busy = true; this.error = null; this.restoreFailed = false; this.emit();
    try {
      const cached = readCachedWorkspace();
      this.cachedOrder = [...cached.ids];
      const preferred = this.activeId;
      for (const id of cached.ids) {
        if (!this.current(token)) return;
        if ([...this.files.values()].some(file => file.cacheId === id)) continue;
        try {
          const file = await loadCachedFile(id);
          if (!this.current(token)) return;
          if (!file) { this.cachedOrder = this.cachedOrder.filter(value => value !== id); continue; }
          if (this.files.has(file.documentId)) {
            this.cachedOrder = this.cachedOrder.filter(value => value !== id);
            void removeCachedFile(id).catch(() => {}); continue;
          }
          const response = await fetch(`/api/reading/documents/${file.documentId}${readingFormat(file.name) === 'pdf' ? '' : '?snapshot=1'}`, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
          if (!this.current(token)) return;
          if (response.status === 404) {
            this.cachedOrder = this.cachedOrder.filter(value => value !== id);
            void removeCachedFile(id).catch(() => {}); this.error = 'restoreFailed'; continue;
          }
          if (!response.ok) throw new Error('Restore failed');
          const data = await response.json() as { document: ReadingDocument; scope: Scope; snapshot?: ReadingImportSnapshot | null };
          if (!this.current(token)) return;
          const restoredFile = new File([file.blob], file.name, { type: file.type });
          const content = data.document.format === 'pdf' ? undefined : await this.readContent(restoredFile, data.document, file.resources, file.path, data.snapshot);
          if (!this.current(token)) return;
          this.add(data.document, restoredFile, data.scope, id, true, content);
          this.emit();
        } catch { if (this.current(token)) { this.error = 'restoreFailed'; this.restoreFailed = true; } }
      }
      const order = new Map(this.cachedOrder.map((id, index) => [id, index]));
      this.files = new Map([...this.files].sort(([, a], [, b]) =>
        (order.get(a.cacheId || '') ?? Number.MAX_SAFE_INTEGER) - (order.get(b.cacheId || '') ?? Number.MAX_SAFE_INTEGER)));
      this.activeId = preferred && this.files.has(preferred) ? preferred :
        [...this.files.values()].find(file => file.cacheId === cached.activeId)?.view.id || [...this.files.keys()].at(-1) || null;
      this.persist();
    } catch { if (this.current(token)) { this.error = 'restoreFailed'; this.restoreFailed = true; } }
    finally { if (this.current(token)) { this.busy = false; this.emit(); } }
  }
  updateState(update: Partial<ReadingState>, immediate = false, id = this.activeId) {
    const file = id ? this.files.get(id) : undefined;
    if (file) file.session.update({ ...file.session.document.state, ...update }, immediate);
  }
  selection(text: string, page: number, top: number, id = this.activeId) {
    const file = id ? this.files.get(id) : undefined;
    if (!file) return;
    file.view.selectedText = text; file.view.selectionTop = top; file.view.selectionPage = page;
    this.updateState({ currentPage: page }, false, id); this.emit();
  }
  updateCard(id: string, update: Partial<ReadingCard>, immediate = false) {
    const file = this.active;
    if (file) file.session.update({ ...file.session.document.state, cards: file.session.document.state.cards.map(card => card.id === id ? { ...card, ...update } : card) }, immediate);
  }
  async generate(noReference: string) {
    const file = this.active;
    if (!file || this.busy || !file.view.selectedText || file.view.generating) return;
    const generation = ++file.generation;
    const sourceText = file.view.selectedText, page = file.view.selectionPage, top = file.view.selectionTop;
    file.view.generating = true; file.view.error = null; this.error = null; this.emit();
    const valid = () => !this.disposed && this.files.get(file.view.id) === file && generation === file.generation;
    try {
      const response = await fetch('/api/reading/questions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: sourceText, count: 3, difficulty: 'deep' }) });
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.questions) || !data.questions.length) throw new Error('Generation failed');
      if (!valid()) return;
      const cards: ReadingCard[] = data.questions.map((item: { question: string; referenceAnswer: string }, offset: number) => ({
        id: crypto.randomUUID(), createdAt: new Date().toISOString(), question: item.question, referenceAnswer: item.referenceAnswer || noReference,
        ...(file.session.document.import ? { sourceReference: referenceFor(file.session.document.import.snapshotId, file.session.document.format, file.view.content, page, top) } : {}),
        sourceText, page, top: top + offset * 30, answer: '', submitted: false, showReference: false, favorite: true, closed: false,
      }));
      file.session.update({ ...file.session.document.state, cards: [...file.session.document.state.cards, ...cards] }, true);
    } catch { if (valid()) file.view.error = 'generateFailed'; }
    finally { if (valid()) { file.view.generating = false; this.emit(); } }
  }
  async close(id = this.activeId) {
    if (!id || this.busy) return;
    const file = this.files.get(id); if (!file) return;
    const token = ++this.operation;
    this.busy = true; this.error = null; file.generation++; file.view.generating = false; this.emit();
    try {
      await file.session.flush();
      if (!this.current(token)) return;
      if (file.session.dirty) { this.error = 'closeFailed'; return; }
      const ids = [...this.files.keys()], index = ids.indexOf(id);
      const nextActive = this.activeId !== id ? this.activeId : ids[index + 1] || ids[index - 1] || null;
      const nextOrder = this.cachedOrder.filter(value => value !== file.cacheId);
      // Persist removal before discarding the in-memory document.
      writeCachedWorkspace({ ids: nextOrder, activeId: nextActive ? this.files.get(nextActive)?.cacheId || null : null });
      this.cachedOrder = nextOrder; this.activeId = nextActive;
      this.files.delete(id); file.session.dispose(); URL.revokeObjectURL(file.view.url);
      if (file.cacheId) void removeCachedFile(file.cacheId).catch(() => {});
    } catch { this.error = 'closeCacheFailed'; }
    finally { if (this.current(token)) { this.busy = false; this.emit(); } }
  }
  retrySave() { return this.active?.session.flush(); }
  flushAll() { return Promise.allSettled([...this.files.values()].map(file => file.session.flush())); }
  async reloadRemote() {
    try { await this.active?.session.reloadRemote(); }
    catch { this.error = 'restoreFailed'; this.emit(); }
  }
  dispose() {
    this.disposed = true; this.operation++;
    for (const file of this.files.values()) { file.session.dispose(); URL.revokeObjectURL(file.view.url); }
    this.files.clear();
  }
}
