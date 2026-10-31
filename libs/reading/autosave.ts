import { readingConfig } from '../../config/reading';
import { readingStateSchema, type ReadingDocument, type ReadingState } from './session';
import { combineReadingConflict } from './conflict';

export type SaveStatus = 'saved' | 'local' | 'pending' | 'saving' | 'error' | 'conflict' | 'loginRequired';
export type ReadingView = { document: ReadingDocument; status: SaveStatus; localBackupAvailable: boolean; cloudUnavailable?: boolean };
type Draft = { writer?: string; baseRevision: number; state: ReadingState; operationId?: string };
const key = (id: string) => `reading-draft-v1:${id}`;

/** A serial save queue per document; old-file responses can never mutate a new session. */
export class ReadingAutosave {
  document: ReadingDocument;
  status: SaveStatus = 'saved';
  localBackupAvailable = true;
  private cloudUnavailable = false;
  private pending = false;
  private timer?: ReturnType<typeof setTimeout>;
  private inFlight?: Promise<void>;
  private disposed = false;
  private writer = crypto.randomUUID();
  private changeVersion = 0;
  private operationId = crypto.randomUUID();
  constructor(document: ReadingDocument, private publish: (view: ReadingView) => void, private writable = true) {
    this.document = document;
    if (!writable) { this.emit(); return; }
    if (document.state.syncMode === 'local') this.status = 'local';
    try {
      const ownDraft = sessionStorage.getItem(key(document.id));
      const raw = ownDraft || localStorage.getItem(key(document.id));
      if (raw) {
        const draft = JSON.parse(raw) as Draft;
        const state = readingStateSchema.parse(draft.state);
        if (JSON.stringify(state) === JSON.stringify(document.state)) this.removeBackup();
        else {
          if (draft.operationId && /^[0-9a-f-]{36}$/i.test(draft.operationId)) this.operationId = draft.operationId as typeof this.operationId;
          this.document = { ...document, state };
          this.pending = true;
          this.status = state.syncMode === 'local' ? 'pending' : draft.baseRevision === document.revision && Boolean(ownDraft) ? 'pending' : 'conflict';
        }
      }
    } catch { this.localBackupAvailable = false; }
    if (this.pending) this.backup();
    this.emit();
    if (this.status === 'pending') this.schedule();
  }
  get dirty() { return this.pending || Boolean(this.inFlight); }
  private emit() { if (!this.disposed) this.publish({ document: this.document, status: this.status, localBackupAvailable: this.localBackupAvailable, ...(this.cloudUnavailable ? { cloudUnavailable: true } : {}) }); }
  private retainLocally() {
    this.document = { ...this.document, state: { ...this.document.state, syncMode: 'local' } };
    this.cloudUnavailable = true;
    this.backup();
    this.pending = !this.localBackupAvailable;
    this.status = this.pending ? 'error' : 'local';
    this.emit();
  }
  private backup() {
    if (this.disposed) return;
    try {
      const raw = JSON.stringify({ writer: this.writer, baseRevision: this.document.revision, state: this.document.state, operationId: this.operationId });
      sessionStorage.setItem(key(this.document.id), raw);
      localStorage.setItem(key(this.document.id), raw);
      this.localBackupAvailable = true;
    } catch { this.localBackupAvailable = false; }
  }
  private removeBackup() {
    const tabRaw = sessionStorage.getItem(key(this.document.id));
    if (tabRaw && JSON.parse(tabRaw).writer === this.writer) sessionStorage.removeItem(key(this.document.id));
    const raw = localStorage.getItem(key(this.document.id));
    if (raw && JSON.parse(raw).writer === this.writer) localStorage.removeItem(key(this.document.id));
  }
  private schedule() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { void this.flush(); }, readingConfig.autosaveDelayMs);
  }
  update(state: ReadingState, immediate = false) {
    if (!this.writable) return;
    if (JSON.stringify(state) === JSON.stringify(this.document.state)) return;
    this.changeVersion++;
    // Keep one id across retries so the server can deduplicate a request later.
    this.operationId = crypto.randomUUID();
    this.document = { ...this.document, state };
    if (state.syncMode !== 'local') this.cloudUnavailable = false;
    this.pending = true;
    this.backup();
    if (this.status !== 'conflict' || state.syncMode === 'local') {
      this.status = 'pending';
      if (immediate) void this.flush(); else this.schedule();
    }
    this.emit();
  }
  browse(update: Pick<Partial<ReadingState>, 'currentPage' | 'scale'>) {
    this.document = { ...this.document, state: { ...this.document.state, ...update } };
    this.emit();
  }
  private shouldContinue() { return this.pending && this.status === 'pending'; }
  private hasQueuedWork() { return Boolean(this.inFlight) || this.shouldContinue(); }
  async flush(): Promise<void> {
    clearTimeout(this.timer);
    if (this.inFlight) { await this.inFlight; if (this.hasQueuedWork()) await this.flush(); return; }
    if (!this.pending || this.status === 'conflict') return;
    const { id, revision, state } = this.document;
    if (state.syncMode === 'local') {
      this.backup();
      this.pending = !this.localBackupAvailable;
      this.status = this.localBackupAvailable ? 'local' : 'error';
      this.emit();
      return;
    }
    this.pending = false;
    this.status = 'saving'; this.emit();
    this.inFlight = (async () => {
      try {
        const response = await fetch(`/api/reading/documents/${id}`, {
          method: 'PUT', signal: AbortSignal.timeout(15000), headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ revision, state, operationId: this.operationId }),
          // Drafts also survive a failed or oversized keepalive request.
          keepalive: new Blob([JSON.stringify({ revision, state, operationId: this.operationId })]).size < 60000,
        });
        if (response.status === 404 || response.status === 410) { this.retainLocally(); return; }
        if (!response.ok) {
          this.pending = true;
          this.status = this.document.state.syncMode === 'local' ? 'pending' : response.status === 401 ? 'loginRequired' : response.status === 409 ? 'conflict' : 'error';
          return;
        }
        const data = await response.json() as { document: ReadingDocument; persisted?: boolean };
        this.document = { ...this.document, revision: data.document.revision };
        if (this.pending) { this.backup(); this.status = 'pending'; }
        else {
          this.status = data.persisted === false ? 'local' : 'saved';
          if (data.persisted !== false) {
            try { this.removeBackup(); } catch { this.localBackupAvailable = false; }
          }
        }
      } catch { this.pending = true; this.status = this.document.state.syncMode === 'local' ? 'pending' : 'error'; }
      finally { this.inFlight = undefined; this.emit(); }
    })();
    await this.inFlight;
    if (this.shouldContinue()) await this.flush();
  }
  /** Explicit user choice after a conflict; never silently overwrite another tab. */
  async combineRemote() {
    if (!this.writable || this.disposed || this.status !== 'conflict') return;
    try {
      const response = await fetch(`/api/reading/documents/${this.document.id}`, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
      if (this.disposed || this.status !== 'conflict') return;
      if (response.status === 404 || response.status === 410) { this.retainLocally(); return; }
      if (!response.ok) throw new Error('remote_unavailable');
      const { document, deletedIds } = await response.json() as { document: ReadingDocument; deletedIds?: string[] };
      if (this.disposed || this.status !== 'conflict') return;
      const state = combineReadingConflict(this.document, document, deletedIds);
      this.document = { ...this.document, revision: document.revision, state };
      this.pending = true;
      this.status = 'pending';
      this.backup(); this.emit();
      await this.flush();
    } catch {
      // A failed merge keeps the draft and the conflict controls available.
      if (!this.disposed && this.status === 'conflict') this.emit();
    }
  }
  async reloadRemote() {
    if (this.disposed || this.document.state.syncMode === 'local') return;
    const version = this.changeVersion;
    const response = await fetch(`/api/reading/documents/${this.document.id}`, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
    if (this.disposed || version !== this.changeVersion) return;
    if (response.status === 404 || response.status === 410) { this.retainLocally(); return; }
    if (!response.ok) { this.status = 'error'; this.emit(); return; }
    const { document } = await response.json() as { document: ReadingDocument };
    if (this.disposed || version !== this.changeVersion) return;
    // Validate identity and reference compatibility even when the user elects
    // to replace local results; a reload must not switch the open original.
    combineReadingConflict(this.document, document);
    clearTimeout(this.timer);
    this.document = document; this.pending = false; this.status = 'saved';
    try { this.removeBackup(); } catch { this.localBackupAvailable = false; }
    this.emit();
  }
  dispose() {
    this.disposed = true;
    clearTimeout(this.timer);
    void this.flush();
  }
}
