import type { SourceRange } from './source-highlight';
import { referenceFor, type ReadingImportSnapshot, type ReadingWebVersion } from './import-model';
import { ReadingAutosave, type ReadingView } from './autosave';
import { createReadingClient } from './client';
import { readDefaultReadingSyncMode, saveDefaultReadingSyncMode } from './preferences';
import { exportReadingBackup, restoreReadingBackup } from './backup';
import { cacheReadingFile, loadCachedFile, readCachedWorkspace, removeCachedFile, writeCachedWorkspace } from './file-cache';
import { readingImageType, resolveReadingImagePath } from './images';
import { emptyReadingState, readingConfig, readingFormat } from './session';
import type { ReadingSyncMode } from '../../config/reading';
import type { CachedReadingResource } from './file-cache';
import type { ReadableContent } from './text-parser';
import type { ReadingCard, ReadingDocument, ReadingState } from './session';
import { getReadingPlatform } from './platform';
import { migrateReadingVersion, previewReadingRelocation, type ReadingManualRelocation, type ReadingRelocation } from './content-update';

type Scope = 'guest' | 'account';
export type WorkspaceError = 'folderTooLarge' | 'folderNoMarkdown' | 'unsupportedFormat' | 'fileTooLarge' | 'invalidFile' | 'noText' | 'textTooLarge' | 'unsupportedEncoding' | 'openFailed' | 'restoreFailed' | 'closeFailed' | 'closeCacheFailed' | 'generateFailed' | 'loginRequired' | 'syncFailed' | 'invalidUrl' | 'blockedUrl' | 'webFetchFailed' | 'webTimeout' | 'webTooLarge' | 'webUnsupported' | 'webNoArticle' | 'webBusy' | 'webAccessRestricted';
export type ReadingFileView = {
  id: string; name: string; url: string; loadError?: WorkspaceError; web?: { sourceUrl: string; finalUrl: string; fetchedAt: string; versions: ReadingWebVersion[]; unchanged?: boolean }; content?: ReadableContent; reading: ReadingView; scope: Scope;
  selectedText: string; selectedRanges?: SourceRange[]; selectionTop: number; selectionPage: number; generating: boolean; error: 'generateFailed' | 'loginRequired' | 'syncFailed' | 'markLimit' | 'cardLimit' | null; answeringId?: string; answerError?: { cardId: string; code: 'answerFailed' | 'aiUnavailable' | 'saveBeforeAnswer' | 'loginRequired' }; cacheWarning: boolean; restored: boolean;
  associationCandidate?: ReadingDocument;
  versionUpdate?: { id: string; name: string; format: ReadingDocument['format']; url: string; content: ReadableContent; snapshot: ReadingImportSnapshot; items: ReadingRelocation[] };
};
export type ReadingPendingTab = { id: string; name: string; status: 'loading' | 'error' | 'cancelled'; error?: WorkspaceError };
type PendingSource = { kind: 'web'; url: string } | { kind: 'file'; file: File; resources: CachedReadingResource[] };
export type WorkspaceView = { files: ReadingFileView[]; pendingTabs: ReadingPendingTab[]; activeId: string | null; busy: boolean; refreshingId: string | null; error: WorkspaceError | null; restoreFailed: boolean };
type ManagedFile = { view: ReadingFileView; session: ReadingAutosave; cacheId: string | null; generation: number; answerController?: AbortController; deviceSnapshot?: ReadingImportSnapshot; cloudRegistered?: boolean; syncGeneration?: number; associationMode?: ReadingSyncMode; associating?: boolean; versionUpdate?: { file: File; document: ReadingDocument; snapshot: ReadingImportSnapshot; content: ReadableContent } };
export const emptyWorkspace = (): WorkspaceView => ({ files: [], pendingTabs: [], activeId: null, busy: false, refreshingId: null, error: null, restoreFailed: false });

/** One autosave queue and selection per open document; only the active document is rendered. */
export class ReadingWorkspace {
  private files = new Map<string, ManagedFile>();
  private pending = new Map<string, { view: ReadingPendingTab; source: PendingSource }>();
  private loadController: AbortController | null = null;
  private retryingId: string | null = null;
  private activeId: string | null = null;
  private cachedOrder: string[] = [];
  private busy = false;
  private refreshingId: string | null = null;
  private selectionVersion = 0;
  private error: WorkspaceError | null = null;
  private restoreFailed = false;
  private operation = 0;
  private disposed = false;
  defaultSyncMode: ReadingSyncMode;
  constructor(private publish: (view: WorkspaceView) => void, private options: { localGuest?: boolean; accountId?: string } = {}) {
    this.defaultSyncMode = options.accountId ? readDefaultReadingSyncMode(options.accountId) : 'local';
  }
  setDefaultSyncMode(mode: ReadingSyncMode) {
    if (!this.options.accountId) return;
    saveDefaultReadingSyncMode(this.options.accountId, mode);
    this.defaultSyncMode = mode;
  }
  exportActiveBackup() {
    const file = this.active;
    if (!file || file.view.scope !== 'account' || !this.options.accountId) throw new Error('login_required');
    return exportReadingBackup(file.session.document, this.options.accountId);
  }
  async shareActiveFile() {
    const file = this.active;
    if (!file) return;
    const source = await fetch(file.view.url);
    if (!source.ok) throw new Error('share_unavailable');
    const platform = getReadingPlatform();
    if (platform.shareFile) await platform.shareFile({ name: file.view.name, type: source.headers.get('content-type') || 'application/octet-stream', size: Number(source.headers.get('content-length')) || 0, bytes: await source.blob() });
    else if (file.view.web?.sourceUrl && navigator.share) await navigator.share({ title: file.view.name, url: file.view.web.sourceUrl });
    else throw new Error('share_unavailable');
  }
  async openPlatformFile() {
    const source = await getReadingPlatform().openFile();
    if (source) await this.open([new File([source.bytes], source.name, { type: source.type })]);
  }
  async prepareFileVersion(replacement: File, expectedId = this.activeId) {
    const source = this.active;
    if (!source || source.view.id !== expectedId || source.view.scope !== 'account' || !source.deviceSnapshot || source.view.web || this.busy || source.session.status === 'conflict') throw new Error('version_unavailable');
    const token = ++this.operation;
    this.busy = true; this.emit();
    try {
      const { parseLocalReadingFile, createLocalReadingSnapshot } = await import('./import-parser.client');
      const parsed = await parseLocalReadingFile(replacement);
      if (!this.current(token)) return;
      const previous = source.session.document;
      if (parsed.format !== previous.format || parsed.fingerprint === previous.fingerprint) throw new Error('invalid_version_target');
      const id = crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', '');
      const snapshot = await createLocalReadingSnapshot(id, replacement, parsed);
      if (!this.current(token)) return;
      const document: ReadingDocument = { id, title: replacement.name, fingerprint: parsed.fingerprint, format: parsed.format, revision: 0,
        import: { snapshotId: snapshot.snapshotId, modelVersion: 1, parser: snapshot.parser }, state: { ...emptyReadingState(), syncMode: 'local' } };
      source.versionUpdate = { file: replacement, document, snapshot, content: parsed.content };
      const items = previewReadingRelocation(previous, source.deviceSnapshot, snapshot);
      if (source.view.versionUpdate) URL.revokeObjectURL(source.view.versionUpdate.url);
      source.view.versionUpdate = { id, name: replacement.name, format: parsed.format, url: URL.createObjectURL(replacement), content: parsed.content, snapshot, items };
    } finally { if (this.current(token)) { this.busy = false; this.emit(); } }
  }
  cancelFileVersion(id = this.activeId) {
    const source = id ? this.files.get(id) : undefined;
    if (source) {
      if (source.view.versionUpdate) URL.revokeObjectURL(source.view.versionUpdate.url);
      delete source.versionUpdate; delete source.view.versionUpdate; this.emit();
    }
  }
  async confirmFileVersion(selectedIds: string[], expectedId = this.activeId, manual: ReadingManualRelocation[] = []) {
    const source = this.active, update = source?.versionUpdate;
    if (!source || source.view.id !== expectedId || !update || !source.deviceSnapshot || this.busy || source.view.scope !== 'account' || !this.options.accountId) throw new Error('version_unavailable');
    const token = ++this.operation;
    this.busy = true; this.emit();
    try {
      const state = migrateReadingVersion(source.session.document, source.deviceSnapshot, update.document, update.snapshot, selectedIds, manual);
      const document = { ...update.document, state };
      // Require durable original storage before creating a usable new version.
      const cacheId = await cacheReadingFile(update.file, document.id, { scope: 'account', ownerId: this.options.accountId });
      if (!this.current(token)) { void removeCachedFile(cacheId).catch(() => {}); return; }
      const identityKey = `reading-device-identity-v1:${this.options.accountId}:${document.format}:${document.fingerprint}`;
      const previousIdentity = localStorage.getItem(identityKey);
      const nextOrder = [...this.cachedOrder, cacheId];
      try {
        localStorage.setItem(this.deviceKey(document.id), JSON.stringify({ document, snapshot: update.snapshot, registered: false }));
        localStorage.setItem(identityKey, document.id);
        writeCachedWorkspace({ ids: nextOrder, activeId: cacheId }, `user:${this.options.accountId}`);
      } catch (error) {
        try {
          localStorage.removeItem(this.deviceKey(document.id));
          if (previousIdentity) localStorage.setItem(identityKey, previousIdentity); else localStorage.removeItem(identityKey);
          this.persist();
        } catch { /* Retain the source workspace in memory if browser storage is full. */ }
        void removeCachedFile(cacheId).catch(() => {});
        throw error;
      }
      const managed = this.add(document, update.file, 'account', cacheId, false, update.content, update.snapshot);
      this.cachedOrder = nextOrder; this.activeId = managed.view.id;
      if (source.view.versionUpdate) URL.revokeObjectURL(source.view.versionUpdate.url);
      delete source.versionUpdate; delete source.view.versionUpdate;
    } finally { if (this.current(token)) { this.busy = false; this.emit(); } }
  }
  restoreActiveBackup(text: string, expectedId = this.activeId) {
    const file = this.active;
    if (!file || file.view.id !== expectedId || file.view.scope !== 'account' || !this.options.accountId || this.busy) throw new Error('backup_unavailable');
    if (file.session.status === 'conflict') throw new Error('backup_conflict');
    const state = restoreReadingBackup(file.session.document, this.options.accountId, text, file.deviceSnapshot);
    // Invalidate a pending sync-mode change before restoring private results locally.
    file.syncGeneration = (file.syncGeneration || 0) + 1;
    file.session.update(state, true);
  }
  private deviceKey(id: string) { return `reading-device-document-v1:${this.options.accountId}:${id}`; }
  private async localGuestImport(file: File, id?: string) {
    const { parseLocalReadingFile, createLocalReadingSnapshot } = await import('./import-parser.client');
    const parsed = await parseLocalReadingFile(file);
    const identityKey = `reading-device-identity-v1:${this.options.accountId || 'guest'}:${parsed.format}:${parsed.fingerprint}`;
    const cachedId = localStorage.getItem(identityKey);
    id ||= cachedId && /^[0-9a-f]{64}$/.test(cachedId) ? cachedId : crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', '');
    localStorage.setItem(identityKey, id);
    let snapshot = await createLocalReadingSnapshot(id, file, parsed);
    let document: ReadingDocument = { id, title: file.name, fingerprint: parsed.fingerprint, format: parsed.format, revision: 0, state: { ...emptyReadingState(), syncMode: 'local', identity: { documentId: id, contentVersionId: crypto.randomUUID() } }, import: { snapshotId: snapshot.snapshotId, modelVersion: 1, parser: snapshot.parser } };
    let registered = false;
    let fresh = true;
    if (this.options.accountId) {
      const stored = localStorage.getItem(this.deviceKey(id));
      if (stored) {
        const value = JSON.parse(stored) as { document: ReadingDocument; snapshot: ReadingImportSnapshot; registered: boolean };
        if (value.document.id !== id || value.document.fingerprint !== parsed.fingerprint || value.snapshot.documentId !== id) throw new Error('invalid_local_document');
        document = value.document; snapshot = value.snapshot; registered = value.registered;
        fresh = false;
      }
    }
    return { document, snapshot, scope: this.options.accountId ? 'account' as const : 'guest' as const, registered, fresh };
  }
  get active() { return this.activeId ? this.files.get(this.activeId) : undefined; }
  get dirty() { return [...this.files.values()].some(file => file.session.dirty); }
  private emit() {
    if (!this.disposed) this.publish({ files: [...this.files.values()].map(file => ({ ...file.view })), pendingTabs: [...this.pending.values()].map(item => ({ ...item.view })), activeId: this.activeId, busy: this.busy, refreshingId: this.refreshingId, error: this.error, restoreFailed: this.restoreFailed });
  }
  private current(token: number) { return !this.disposed && token === this.operation; }
  private persist() {
    writeCachedWorkspace({ ids: this.cachedOrder, activeId: this.active?.cacheId || null }, this.options.accountId ? `user:${this.options.accountId}` : this.options.localGuest ? 'guest' : undefined);
  }
  select(id: string) {
    if (this.disposed || (this.busy && !this.refreshingId && ![...this.pending.values()].some(item => item.view.status === 'loading')) || (!this.files.has(id) && !this.pending.has(id))) return;
    if (this.activeId !== id) { this.selectionVersion++; void this.active?.session.flush(); }
    this.activeId = id; this.error = null;
    try { this.persist(); } catch { const file = this.files.get(id); if (file) file.view.cacheWarning = true; }
    this.emit();
  }
  private beginPending(name: string, source: PendingSource) {
    const id = this.retryingId || `pending-${crypto.randomUUID()}`; this.retryingId = null;
    this.pending.set(id, { view: { id, name, status: 'loading' }, source });
    this.activeId = id; return id;
  }
  private loadError(id: string, error: WorkspaceError) {
    const pending = this.pending.get(id);
    if (pending) pending.view = { ...pending.view, status: 'error', error };
    else { const file = this.files.get(id); if (file) file.view.loadError = error; }
  }
  cancelLoad(id = this.refreshingId || this.activeId) {
    if (!id || !this.busy || (id !== this.refreshingId && this.pending.get(id)?.view.status !== 'loading')) return;
    this.operation++; this.loadController?.abort(); this.loadController = null;
    for (const pending of this.pending.values()) if (pending.view.status === 'loading') pending.view = { ...pending.view, status: 'cancelled', error: undefined };
    this.refreshingId = null; this.busy = false; this.loadController = null; this.emit();
  }
  async retryLoad(id: string) {
    const pending = this.pending.get(id); if (!pending || this.busy) return;
    this.retryingId = id;
    if (pending.source.kind === 'web') await this.openWeb(pending.source.url);
    else await this.open([pending.source.file], pending.source.resources);
  }
  private add(document: ReadingDocument, file: File, scope: Scope, cacheId: string | null, restored: boolean, content?: ReadableContent, deviceSnapshot?: ReadingImportSnapshot, registered = false) {
    if (scope === 'guest') document = { ...document, state: { cards: [], currentPage: 1, scale: document.state.scale } };
    let managed: ManagedFile | undefined;
    let latest!: ReadingView;
    const session = new ReadingAutosave(document, reading => {
      latest = reading;
      if (managed && reading.cloudUnavailable) managed.cloudRegistered = false;
      if ((managed?.deviceSnapshot || deviceSnapshot) && this.options.accountId) {
        try { localStorage.setItem(this.deviceKey(reading.document.id), JSON.stringify({ document: reading.document, snapshot: managed?.deviceSnapshot || deviceSnapshot, registered: managed?.cloudRegistered ?? registered })); }
        catch { reading.localBackupAvailable = false; }
      }
      if (managed && this.files.get(managed.view.id) === managed) { managed.view.reading = reading; this.emit(); }
    }, scope === 'account');
    managed = {
      session, cacheId, generation: 0, deviceSnapshot, cloudRegistered: registered,
      view: { id: document.id, name: file.name, url: URL.createObjectURL(file), content, reading: latest, scope,
        selectedText: '', selectionTop: 16, selectionPage: 1, generating: false, error: null, cacheWarning: !cacheId,
        restored: restored || document.revision > 0 || latest.document.state.cards.length > 0 },
    };
    this.files.set(document.id, managed);
    return managed;
  }
  private async webContent(document: ReadingDocument, snapshot: ReadingImportSnapshot, cached: CachedReadingResource[] = []) {
    if (snapshot.documentId !== document.id || snapshot.snapshotId !== document.import?.snapshotId || snapshot.source.kind !== 'web' || snapshot.modelVersion !== 1) throw new Error('Invalid web snapshot');
    const assets: NonNullable<ReadableContent['assets']> = {};
    const available = new Map(cached.map(item => [item.path, item]));
    await Promise.all(snapshot.resources.map(async resource => {
      try {
        const stored = available.get(resource.path);
        if (stored) assets[resource.path] = { bytes: new Uint8Array(await stored.blob.arrayBuffer()), type: resource.mediaType };
        else {
          const response = await fetch(`/api/reading/documents/${document.id}/images/${resource.path}`, { cache: 'no-store', signal: this.loadController ? AbortSignal.any([this.loadController.signal, AbortSignal.timeout(10000)]) : AbortSignal.timeout(10000) });
          if (response.ok) assets[resource.path] = { bytes: new Uint8Array(await response.arrayBuffer()), type: resource.mediaType };
        }
      } catch { /* Retain readable text and use the existing image failure placeholder. */ }
    }));
    return { ...structuredClone(snapshot.content), assets };
  }
  private setWeb(file: ManagedFile, snapshot: ReadingImportSnapshot, versions: ReadingWebVersion[], unchanged?: boolean) {
    if (snapshot.source.kind === 'web') file.view.web = { sourceUrl: snapshot.source.url, finalUrl: snapshot.source.finalUrl, fetchedAt: snapshot.source.fetchedAt, versions, unchanged };
  }
  async openWeb(url: string, refetchId?: string, preserveHistory = false) {
    if (this.busy || this.disposed) return;
    const token = ++this.operation; this.refreshingId = null;
    const selection = this.selectionVersion, activeAtStart = this.activeId;
    this.loadController = new AbortController();
    const pendingId = refetchId || this.beginPending(url, { kind: 'web', url });
    const previousView = refetchId ? this.files.get(refetchId)?.view : undefined;
    if (previousView) previousView.loadError = undefined;
    const shouldActivate = () => refetchId ? activeAtStart === refetchId && selection === this.selectionVersion : this.activeId === pendingId;
    this.refreshingId = refetchId || null;
    this.busy = true; this.error = null; this.emit();
    try {
      // Keep any old version intact and saved before fetching a potential new one.
      if (refetchId) {
        const previous = this.files.get(refetchId);
        await previous?.session.flush();
        if (!this.current(token)) return;
        if (previous?.session.dirty) { this.loadError(pendingId, 'closeFailed'); return; }
      }
      const response = await fetch('/api/reading/web', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(refetchId ? { documentId: refetchId, preserveHistory } : { url, preserveHistory }), signal: AbortSignal.any([this.loadController!.signal, AbortSignal.timeout(55000)]) });
      const data = await response.json();
      if (!this.current(token)) return;
      if (!response.ok) {
        const errors: Record<string, WorkspaceError> = { access_restricted: 'webAccessRestricted', invalid_url: 'invalidUrl', blocked_url: 'blockedUrl', fetch_failed: 'webFetchFailed', fetch_timeout: 'webTimeout', web_too_large: 'webTooLarge', unsupported_web: 'webUnsupported', no_article: 'webNoArticle', web_busy: 'webBusy', no_text: 'webNoArticle', text_too_large: 'textTooLarge' };
        this.loadError(pendingId, errors[data.code] || 'openFailed'); return;
      }
      await this.showWeb(data.document, data.snapshot, data.scope, data.versions || [], data.unchanged, token, shouldActivate);
      if (this.current(token) && !refetchId) this.pending.delete(pendingId);
    } catch { if (this.current(token)) this.loadError(pendingId, 'webFetchFailed'); }
    finally { if (this.current(token)) { this.busy = false; this.refreshingId = null; this.loadController = null; this.emit(); } }
  }
  private async showWeb(document: ReadingDocument, snapshot: ReadingImportSnapshot, scope: Scope, versions: ReadingWebVersion[], unchanged: boolean | undefined, token: number, shouldActivate = () => true) {
    const existing = this.files.get(document.id);
    if (existing) {
      this.setWeb(existing, snapshot, versions, unchanged); if (shouldActivate()) this.activeId = document.id;
      try { this.persist(); } catch { existing.view.cacheWarning = true; }
      return;
    }
    const content = await this.webContent(document, snapshot);
    if (!this.current(token)) return;
    const file = new File([document.id], document.title, { type: 'application/x-reading-web' });
    let cacheId: string | null = null;
    const resources = Object.entries(content.assets).map(([path, asset]) => ({ path, type: asset.type, blob: new Blob([new Uint8Array(asset.bytes)], { type: asset.type }) }));
    try { cacheId = await cacheReadingFile(file, document.id, { resources }); } catch { /* The server snapshot still remains available. */ }
    if (!this.current(token)) { if (cacheId) void removeCachedFile(cacheId).catch(() => {}); return; }
    const managed = this.add(document, file, scope, cacheId, false, content);
    this.setWeb(managed, snapshot, versions, unchanged);
    for (const other of this.files.values()) if (other.view.web?.sourceUrl === managed.view.web?.sourceUrl && other.view.web) other.view.web.versions = versions;
    if (cacheId) this.cachedOrder.push(cacheId);
    if (shouldActivate()) this.activeId = document.id;
    try { this.persist(); } catch { managed.view.cacheWarning = true; }
  }
  async openCloudDocument(id: string) {
    if (this.busy || this.disposed) return;
    if (this.files.has(id)) { this.select(id); return; }
    const token = ++this.operation;
    this.busy = true; this.error = null; this.emit();
    try {
      const client = createReadingClient();
      const data = await client.getDocument(id, true);
      if (!this.current(token)) return;
      if (data.document.format === 'web') throw new Error('Use web version opening');
      if (data.document.state.syncMode !== 'full') throw new Error('Original is not synced');
      const blob = await client.downloadOriginal(id, data.document.fingerprint);
      if (!this.current(token)) return;
      const file = new File([blob], data.document.title, { type: blob.type });
      const snapshot = data.snapshot as ReadingImportSnapshot | undefined;
      const content = data.document.format === 'pdf' ? undefined : await this.readContent(file, data.document, [], file.name, snapshot);
      if (!this.current(token)) return;
      let cacheId: string | null = null;
      try { cacheId = await cacheReadingFile(file, id, { scope: 'account', ownerId: snapshot ? this.options.accountId : undefined }); } catch { /* Reading remains available until the app closes. */ }
      if (!this.current(token)) { if (cacheId) void removeCachedFile(cacheId).catch(() => {}); return; }
      this.add(data.document, file, 'account', cacheId, true, content, this.options.accountId ? snapshot : undefined, true);
      if (cacheId) this.cachedOrder.push(cacheId);
      this.activeId = id;
      this.persist();
    } catch { if (this.current(token)) this.error = 'restoreFailed'; }
    finally { if (this.current(token)) { this.busy = false; this.emit(); } }
  }
  async openWebVersion(id: string) {
    if (this.busy || this.disposed) return;
    if (this.files.has(id)) { this.select(id); return; }
    const token = ++this.operation; this.refreshingId = null;
    this.busy = true; this.error = null; this.emit();
    try {
      const response = await fetch(`/api/reading/documents/${id}?snapshot=1`, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error('Version unavailable');
      const data = await response.json();
      if (!this.current(token)) return;
      await this.showWeb(data.document, data.snapshot, data.scope, data.versions || [], undefined, token);
    } catch { if (this.current(token)) this.error = 'restoreFailed'; }
    finally { if (this.current(token)) { this.busy = false; this.loadController = null; this.emit(); } }
  }
  private async readContent(file: File, document: ReadingDocument, resources: CachedReadingResource[] = [], path = file.name, snapshot?: ReadingImportSnapshot | null) {
    if (document.import && (!snapshot || snapshot.snapshotId !== document.import.snapshotId || snapshot.documentId !== document.id || snapshot.modelVersion !== 1)) throw new Error('Import snapshot unavailable');
    const { parseReadableDocument } = await import('./text-parser');
    let content: ReadableContent;
    if (snapshot && document.format !== 'epub' && document.format !== 'docx') content = structuredClone(snapshot.content);
    else {
      try { content = parseReadableDocument(new Uint8Array(await file.arrayBuffer()), document.format as Exclude<ReadingDocument['format'], 'pdf' | 'web'>, file.name.replace(/\.[^.]+$/, '')); }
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
    const importDefaultSyncMode = this.defaultSyncMode;
    const token = ++this.operation; this.refreshingId = null;
    this.loadController?.abort();
    for (const item of this.pending.values()) if (item.view.status === 'loading') item.view.status = 'cancelled';
    this.loadController = new AbortController();
    const placeholders = files.map(file => this.beginPending(file.name, { kind: 'file', file, resources }));
    this.busy = true; this.error = null; this.emit();
    try {
      for (const [index, file] of files.entries()) {
        const pendingId = placeholders[index];
        if (!this.current(token)) return;
        try {
          const response = this.options.localGuest || this.options.accountId ? Response.json(await this.localGuestImport(file)) : await fetch('/api/reading/parse', { method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name) }, body: file, signal: this.loadController.signal });
          if (!response.ok) {
            const code = (await response.json().catch(() => ({}))).code;
            const errors: Record<string, WorkspaceError> = { unsupported_format: 'unsupportedFormat', file_too_large: 'fileTooLarge', invalid_file: 'invalidFile', no_text: 'noText', text_too_large: 'textTooLarge', unsupported_encoding: 'unsupportedEncoding' };
            if (this.current(token)) { this.loadError(pendingId, errors[code] || 'openFailed'); this.emit(); }
            continue;
          }
          const data = await response.json() as { document: ReadingDocument; scope: Scope; snapshot?: ReadingImportSnapshot | null; versions?: ReadingWebVersion[]; registered?: boolean; fresh?: boolean };
          if (!this.current(token)) return;
          // Content identity, not filename, determines whether this is already open.
          const existing = this.files.get(data.document.id);
          if (existing && !resources.length) { if (this.activeId === pendingId) this.activeId = data.document.id; this.pending.delete(pendingId); this.emit(); continue; }
          const path = file.webkitRelativePath || file.name;
          const content = data.document.format === 'pdf' ? undefined : await this.readContent(file, data.document, resources, path, data.snapshot);
          if (!this.current(token)) return;
          let cacheId: string | null = null;
          try { cacheId = await cacheReadingFile(file, data.document.id, { path, scope: data.scope, ownerId: this.options.accountId, resources: resources.filter(resource => content?.assets?.[resource.path]) }); } catch { /* Reading remains available without a file cache. */ }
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
            if (this.activeId === pendingId) this.activeId = existing.view.id; this.pending.delete(pendingId); this.emit(); continue;
          }
          const managed = this.add(data.document, file, data.scope, cacheId, false, content, this.options.accountId ? data.snapshot || undefined : undefined, data.registered);
          if (cacheId) this.cachedOrder.push(cacheId);
          if (this.activeId === pendingId) this.activeId = managed.view.id;
          this.pending.delete(pendingId);
          try { this.persist(); } catch { managed.view.cacheWarning = true; }
          if (data.fresh && data.scope === 'account' && importDefaultSyncMode !== 'local') {
            await this.setSyncMode(importDefaultSyncMode, managed.view.id);
            if (!this.current(token)) return;
          }
          this.emit();
        } catch (error) { if (this.current(token)) {
          const code = error instanceof Error ? error.message : '';
          const errors: Record<string, WorkspaceError> = { unsupported_format: 'unsupportedFormat', file_too_large: 'fileTooLarge', invalid_file: 'invalidFile', no_text: 'noText', text_too_large: 'textTooLarge', unsupported_encoding: 'unsupportedEncoding' };
          this.loadError(pendingId, errors[code] || 'openFailed'); this.emit();
        } }
      }
      try { this.persist(); } catch { if (this.active) this.active.view.cacheWarning = true; }
    } finally { if (this.current(token)) { this.busy = false; this.loadController = null; this.emit(); } }
  }
  async restore() {
    if (this.disposed) return;
    const token = ++this.operation; this.refreshingId = null;
    this.busy = true; this.error = null; this.restoreFailed = false; this.emit();
    try {
      const cached = readCachedWorkspace(this.options.accountId ? `user:${this.options.accountId}` : this.options.localGuest ? 'guest' : undefined);
      this.cachedOrder = [...cached.ids];
      const preferred = this.activeId;
      for (const id of cached.ids) {
        if (!this.current(token)) return;
        if ([...this.files.values()].some(file => file.cacheId === id)) continue;
        try {
          const file = await loadCachedFile(id);
          if (!this.current(token)) return;
          if (!file) { this.cachedOrder = this.cachedOrder.filter(value => value !== id); continue; }
          if (file.ownerId && file.ownerId !== this.options.accountId) continue;
          if (this.files.has(file.documentId)) {
            this.cachedOrder = this.cachedOrder.filter(value => value !== id);
            void removeCachedFile(id).catch(() => {}); continue;
          }
          const localGuest = ((this.options.localGuest && file.scope === 'guest') || (this.options.accountId && file.ownerId === this.options.accountId)) && file.type !== 'application/x-reading-web';
          let response = localGuest ? Response.json(await this.localGuestImport(new File([file.blob], file.name, { type: file.type }), file.documentId)) : await fetch(`/api/reading/documents/${file.documentId}${file.type !== 'application/x-reading-web' && readingFormat(file.name) === 'pdf' ? '' : '?snapshot=1'}`, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
          if (response.status === 404 && file.scope === 'guest' && file.type !== 'application/x-reading-web') {
            response = await fetch('/api/reading/parse', { method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name), 'X-Reading-Guest-Only': '1' }, body: file.blob, signal: AbortSignal.timeout(60000) });
          }
          if (!this.current(token)) return;
          if (response.status === 404) {
            // Cloud deletion or an account switch must never destroy a local original.
            this.error = 'restoreFailed'; this.restoreFailed = true; continue;
          }
          if (!response.ok) throw new Error('Restore failed');
          const data = await response.json() as { document: ReadingDocument; scope: Scope; snapshot?: ReadingImportSnapshot | null; versions?: ReadingWebVersion[]; registered?: boolean };
          if (!this.current(token)) return;
          const restoredFile = new File([file.blob], file.name, { type: file.type });
          const content = data.document.format === 'web' && data.snapshot ? await this.webContent(data.document, data.snapshot, file.resources) : data.document.format === 'pdf' ? undefined : await this.readContent(restoredFile, data.document, file.resources, file.path, data.snapshot);
          if (!this.current(token)) return;
          const managed = this.add(data.document, restoredFile, data.scope, id, true, content, localGuest && this.options.accountId ? data.snapshot || undefined : undefined, data.registered);
          if (data.document.format === 'web' && data.snapshot) this.setWeb(managed, data.snapshot, data.versions || []);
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
    finally { if (this.current(token)) { this.busy = false; this.loadController = null; this.emit(); } }
  }
  updateState(update: Partial<ReadingState>, immediate = false, id = this.activeId) {
    const file = id ? this.files.get(id) : undefined;
    if (file?.associating) return;
    if (file?.view.scope === 'guest') {
      file.session.browse({ ...(update.currentPage !== undefined ? { currentPage: update.currentPage } : {}), ...(update.scale !== undefined ? { scale: update.scale } : {}) });
      if (Object.keys(update).some(key => key !== 'currentPage' && key !== 'scale')) { file.view.error = 'loginRequired'; this.emit(); }
      return;
    }
    if (file) file.session.update({ ...file.session.document.state, ...update }, immediate);
  }
  private canEdit(file: ManagedFile) {
    if (file.associating) return false;
    if (file.view.scope === 'account') return true;
    file.view.error = 'loginRequired'; this.emit(); return false;
  }
  selection(text: string, page: number, top: number, id = this.activeId, ranges?: SourceRange[]) {
    const file = id ? this.files.get(id) : undefined;
    if (!file) return;
    file.view.selectedRanges = ranges; file.view.selectedText = text; file.view.selectionTop = top; file.view.selectionPage = page;
    this.updateState({ currentPage: page }, false, id); this.emit();
  }
  updateCard(id: string, update: Partial<ReadingCard>, immediate = false) {
    const file = this.active;
    if (file && !this.canEdit(file)) return;
    if (file) file.session.update({ ...file.session.document.state, cards: file.session.document.state.cards.map(card => card.id === id ? { ...card, ...update } : card) }, immediate);
  }
  toggleMark() {
    const file = this.active; if (!file?.view.selectedText || this.busy) return;
    if (!this.canEdit(file)) return;
    const state = file.session.document.state, view = file.view;
    const same = (mark: NonNullable<typeof state.marks>[number]) => mark.page === view.selectionPage && mark.sourceText === view.selectedText && JSON.stringify(mark.sourceRanges) === JSON.stringify(view.selectedRanges);
    const marks = state.marks || [];
    if (!marks.some(same) && marks.length >= readingConfig.maxMarks) { view.error = 'markLimit'; this.emit(); return; }
    file.session.update({ ...state, marks: marks.some(same) ? marks.filter(mark => !same(mark)) : [...marks, { id: crypto.randomUUID(), sourceText: view.selectedText, page: view.selectionPage, sourceRanges: view.selectedRanges ? structuredClone(view.selectedRanges) : undefined }] }, true);
  }
  createAskCard() {
    const file = this.active; if (!file?.view.selectedText || this.busy) return;
    if (!this.canEdit(file)) return;
    const state = file.session.document.state, view = file.view;
    if (state.cards.length >= readingConfig.maxCards) { view.error = 'cardLimit'; this.emit(); return; }
    const id = crypto.randomUUID();
    const card: ReadingCard = { id, mode: 'ask', question: '', referenceAnswer: '', sourceText: view.selectedText, sourceRanges: view.selectedRanges ? structuredClone(view.selectedRanges) : undefined,
      ...(file.session.document.import ? { sourceReference: referenceFor(file.session.document.import.snapshotId, file.session.document.format, view.content, view.selectionPage, view.selectionTop) } : {}),
      createdAt: new Date().toISOString(), page: view.selectionPage, top: view.selectionTop, answer: '', submitted: false, showReference: false, favorite: false, closed: false };
    file.session.update({ ...state, cards: [...state.cards, card] }, true); return id;
  }
  async answerCard(id: string) {
    const file = this.active;
    if (file && !this.canEdit(file)) return;
    const card = file?.session.document.state.cards.find(card => card.id === id && card.mode === 'ask');
    if (!file || !card?.question.trim() || card.referenceAnswer || this.busy || file.view.answeringId || file.view.generating) return;
    const generation = ++file.generation;
    file.answerController = new AbortController(); file.view.answeringId = id; file.view.answerError = undefined; this.emit();
    const valid = () => !this.disposed && this.files.get(file.view.id) === file && generation === file.generation;
    try {
      await file.session.flush(); if (!valid()) return;
      if (file.session.dirty) { file.view.answerError = { cardId: id, code: 'saveBeforeAnswer' }; return; }
      const input = file.session.document.state.syncMode === 'local' ? { question: card.question, sourceText: card.sourceText } : { documentId: file.view.id, cardId: id };
      const response = await fetch('/api/reading/answer', { method: 'POST', signal: file.answerController.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
      const data = await response.json(); if (!valid()) return;
      if (!response.ok || typeof data.answer !== 'string' || !data.answer.trim()) { file.view.answerError = { cardId: id, code: data.code === 'login_required' ? 'loginRequired' : data.code === 'ai_unavailable' ? 'aiUnavailable' : 'answerFailed' }; return; }
      const state = file.session.document.state;
      file.session.update({ ...state, cards: state.cards.map(card => card.id === id ? { ...card, referenceAnswer: data.answer, submitted: true, favorite: true } : card) }, true);
    } catch { if (valid()) file.view.answerError = { cardId: id, code: 'answerFailed' }; }
    finally { if (valid()) { file.view.answeringId = undefined; file.answerController = undefined; this.emit(); } }
  }
  async generate(noReference: string) {
    const file = this.active;
    if (file && !this.canEdit(file)) return;
    if (!file || this.busy || !file.view.selectedText || file.view.generating || file.view.answeringId) return;
    const generation = ++file.generation;
    const sourceRanges = file.view.selectedRanges ? structuredClone(file.view.selectedRanges) : undefined;
    const sourceText = file.view.selectedText, page = file.view.selectionPage, top = file.view.selectionTop;
    file.view.generating = true; file.view.error = null; this.error = null; this.emit();
    const valid = () => !this.disposed && this.files.get(file.view.id) === file && generation === file.generation;
    try {
      const response = await fetch('/api/reading/questions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: sourceText, count: 3, difficulty: 'deep' }) });
      const data = await response.json();
      if (!response.ok) { if (data.code === 'login_required') { if (valid()) file.view.error = 'loginRequired'; return; } throw new Error('Generation failed'); }
      if (!Array.isArray(data.questions) || !data.questions.length) throw new Error('Generation failed');
      if (!valid()) return;
      const cards: ReadingCard[] = data.questions.map((item: { question: string; referenceAnswer: string }, offset: number) => ({
        id: crypto.randomUUID(), createdAt: new Date().toISOString(), question: item.question, referenceAnswer: item.referenceAnswer || noReference,
        ...(file.session.document.import ? { sourceReference: referenceFor(file.session.document.import.snapshotId, file.session.document.format, file.view.content, page, top) } : {}),
        sourceRanges, sourceText, page, top: top + offset * 30, answer: '', submitted: false, showReference: false, favorite: true, closed: false,
      }));
      file.session.update({ ...file.session.document.state, cards: [...file.session.document.state.cards, ...cards] }, true);
    } catch { if (valid()) file.view.error = 'generateFailed'; }
    finally { if (valid()) { file.view.generating = false; this.emit(); } }
  }
  async setSyncMode(mode: ReadingSyncMode, id = this.activeId) {
    const file = id ? this.files.get(id) : undefined;
    if (!file || file.view.scope !== 'account') return;
    const generation = file.syncGeneration = (file.syncGeneration || 0) + 1;
    const valid = () => !this.disposed && this.files.get(file.view.id) === file && generation === file.syncGeneration;
    if (mode !== 'local' && file.deviceSnapshot && !file.cloudRegistered) {
      try {
        const document = file.session.document;
        const response = await fetch('/api/reading/documents', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
          id: document.id, fingerprint: document.fingerprint, title: document.title, format: document.format, syncMode: mode,
          ...(document.state.identity ? { identity: document.state.identity } : {}),
          ...(mode === 'full' ? { snapshot: file.deviceSnapshot } : {}),
        }) });
        if (!response.ok) {
          const payload = await response.json().catch(() => ({})) as { code?: string; candidate?: ReadingDocument };
          if (payload.code === 'association_required' && payload.candidate && valid()) {
            file.view.associationCandidate = payload.candidate;
            file.associationMode = mode;
            this.emit();
            return;
          }
          throw new Error('sync_registration_failed');
        }
        const data = await response.json() as { document: ReadingDocument };
        if (!valid()) return;
        file.session.document = { ...file.session.document, contentVersionId: data.document.contentVersionId,
          state: { ...file.session.document.state, ...(data.document.state?.identity ? { identity: data.document.state.identity } : {}) } };
        file.cloudRegistered = true;
      } catch { if (valid()) { file.view.error = 'syncFailed'; this.emit(); } return; }
    }
    file.session.update({ ...file.session.document.state, syncMode: mode }, true);
    if (mode !== 'full' || file.session.document.storageKey) return;
    try {
      await file.session.flush();
      if (!valid()) return;
      if (file.session.document.state.syncMode !== 'full') return;
      if (file.session.dirty) throw new Error('save_before_original_upload');
      const source = await fetch(file.view.url);
      if (!valid()) return;
      if (!source.ok) throw new Error('local_file_unavailable');
      const body = await source.blob();
      if (!valid() || file.session.document.state.syncMode !== 'full') return;
      const upload = await fetch(`/api/reading/documents/${file.view.id}/file`, { method: 'POST', headers: { 'Content-Type': source.headers.get('content-type') || 'application/octet-stream' }, body });
      if (!upload.ok) throw new Error('original_upload_failed');
      const data = await upload.json() as { storageKey?: string };
      if (!valid()) return;
      if (data.storageKey) file.session.document = { ...file.session.document, storageKey: data.storageKey };
      file.view.reading = { ...file.view.reading, document: file.session.document };
      if (file.deviceSnapshot && this.options.accountId) {
        try { localStorage.setItem(this.deviceKey(file.view.id), JSON.stringify({ document: file.session.document, snapshot: file.deviceSnapshot, registered: file.cloudRegistered })); }
        catch { file.view.reading.localBackupAvailable = false; }
      }
      this.emit();
    } catch {
      if (!valid()) return;
      file.view.error = 'syncFailed';
      this.emit();
    }
  }
  async confirmAssociation(id = this.activeId) {
    const file = id ? this.files.get(id) : undefined;
    const candidate = file?.view.associationCandidate;
    if (!file || !candidate || file.associating || this.busy || file.view.scope !== 'account' || candidate.format !== file.session.document.format || candidate.fingerprint !== file.session.document.fingerprint) return;
    const mode = file.associationMode || (file.session.document.state.syncMode === 'local' ? this.defaultSyncMode === 'local' ? 'progress' : this.defaultSyncMode : this.defaultSyncMode);
    const generation = file.syncGeneration = (file.syncGeneration || 0) + 1;
    const valid = () => !this.disposed && this.files.get(file.view.id) === file && file.syncGeneration === generation;
    let newCacheId: string | null = null;
    const identityKey = `reading-device-identity-v1:${this.options.accountId}:${candidate.format}:${candidate.fingerprint}`;
    let previousDevice: string | null = null, previousIdentity: string | null = null;
    let persistenceStarted = false;
    file.associating = true; this.busy = true; this.emit();
    try {
      await file.session.flush();
      if (!valid()) return;
      if (file.session.dirty || this.files.has(candidate.id)) throw new Error('association_busy');
      const cached = file.cacheId ? await loadCachedFile(file.cacheId) : null;
      let blob = cached?.blob;
      if (!blob) {
        const original = await fetch(file.view.url);
        if (!original.ok) throw new Error('local_file_unavailable');
        blob = await original.blob();
      }
      if (!valid()) return;
      const original = new File([blob], file.view.name, { type: blob.type });
      const { parseLocalReadingFile, createLocalReadingSnapshot } = await import('./import-parser.client');
      const parsed = await parseLocalReadingFile(original);
      if (parsed.fingerprint !== candidate.fingerprint) throw new Error('original_mismatch');
      let snapshot = await createLocalReadingSnapshot(candidate.id, original, parsed);
      if (candidate.import && candidate.import.snapshotId !== snapshot.snapshotId) {
        const remote = await createReadingClient().getDocument(candidate.id, true);
        const saved = remote.snapshot as ReadingImportSnapshot | undefined;
        if (!saved || saved.documentId !== candidate.id || saved.snapshotId !== candidate.import.snapshotId || saved.source.fingerprint !== parsed.fingerprint || saved.parser.id !== snapshot.parser.id || saved.parser.version !== snapshot.parser.version || JSON.stringify(saved.content.blocks) !== JSON.stringify(snapshot.content.blocks)) throw new Error('snapshot_mismatch');
        snapshot = saved;
      }
      if (!valid()) return;
      const response = await fetch('/api/reading/documents', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: candidate.id, fingerprint: candidate.fingerprint, title: candidate.title, format: candidate.format, syncMode: mode, ...(mode === 'full' ? { snapshot } : {}) }) });
      if (!response.ok) throw new Error('association_failed');
      const data = await response.json() as { document: ReadingDocument };
      if (!valid()) return;
      if (data.document.id !== candidate.id || data.document.fingerprint !== parsed.fingerprint || data.document.format !== parsed.format) throw new Error('association_mismatch');
      const target = { ...data.document, import: { snapshotId: snapshot.snapshotId, modelVersion: 1 as const, parser: snapshot.parser } };
      // Rebind validated local references before merging into the cloud record.
      const moved = restoreReadingBackup({ ...target, state: emptyReadingState() }, this.options.accountId!, exportReadingBackup(file.session.document, this.options.accountId!), snapshot);
      const merge = <T extends { id: string }>(cloud: T[], local: T[]) => {
        const values = [...cloud];
        for (const item of local) {
          const existing = values.find(value => value.id === item.id);
          if (!existing) values.push(item);
          else if (JSON.stringify(existing) !== JSON.stringify(item)) values.push({ ...item, id: crypto.randomUUID() });
        }
        return values;
      };
      const cloud = data.document.state;
      const merged = { ...file.session.document.state, ...cloud,
        identity: cloud.identity || { documentId: candidate.id, contentVersionId: data.document.contentVersionId || crypto.randomUUID() },
        syncMode: mode as ReadingSyncMode, cards: merge(cloud.cards, moved.cards), marks: merge(cloud.marks || [], moved.marks || []), currentPage: moved.currentPage };
      newCacheId = await cacheReadingFile(original, candidate.id, { scope: 'account', ownerId: this.options.accountId, ...(cached?.resources ? { resources: cached.resources } : {}) });
      if (!valid()) { await removeCachedFile(newCacheId); return; }
      const oldId = file.view.id, oldCacheId = file.cacheId;
      const nextOrder = this.cachedOrder.filter(value => value !== oldCacheId).concat(newCacheId);
      // Durable writes precede replacing the open session; failures retain the old tab.
      previousDevice = localStorage.getItem(this.deviceKey(candidate.id));
      previousIdentity = localStorage.getItem(identityKey);
      persistenceStarted = true;
      localStorage.setItem(this.deviceKey(candidate.id), JSON.stringify({ document: { ...target, state: merged }, snapshot, registered: true }));
      writeCachedWorkspace({ ids: nextOrder, activeId: newCacheId }, `user:${this.options.accountId}`);
      localStorage.setItem(identityKey, candidate.id);
      file.session.dispose();
      this.files.delete(oldId);
      const adopted = this.add(target, original, 'account', newCacheId, true, parsed.content, snapshot, true);
      adopted.session.update(merged, true);
      this.cachedOrder = nextOrder; this.activeId = candidate.id;
      URL.revokeObjectURL(file.view.url);
      if (oldCacheId) void removeCachedFile(oldCacheId).catch(() => {});
      this.emit();
      if (mode === 'full') await this.setSyncMode('full', candidate.id);
    } catch {
      if (persistenceStarted && !this.files.has(candidate.id)) {
        try {
          if (previousDevice) localStorage.setItem(this.deviceKey(candidate.id), previousDevice); else localStorage.removeItem(this.deviceKey(candidate.id));
          if (previousIdentity) localStorage.setItem(identityKey, previousIdentity); else localStorage.removeItem(identityKey);
          this.persist();
        } catch { /* Keep the original tab usable if storage itself remains unavailable. */ }
      }
      if (newCacheId && !this.files.has(candidate.id)) void removeCachedFile(newCacheId).catch(() => {});
      if (valid()) { file.view.error = 'syncFailed'; this.emit(); }
    } finally { file.associating = false; this.busy = false; this.emit(); }
  }

  async close(id = this.activeId) {
    if (!id) return;
    if (this.pending.has(id)) {
      if (this.pending.get(id)?.view.status === 'loading') this.cancelLoad(id);
      this.pending.delete(id);
      if (this.activeId === id) this.activeId = [...this.files.keys()].at(-1) || [...this.pending.keys()].at(-1) || null;
      try { this.persist(); } catch {} this.emit(); return;
    }
    if (this.busy) return;
    const file = this.files.get(id); if (!file) return;
    const token = ++this.operation; this.refreshingId = null;
    this.busy = true; this.error = null; file.generation++; file.answerController?.abort(); file.view.answeringId = undefined; file.view.generating = false; this.emit();
    try {
      await file.session.flush();
      if (!this.current(token)) return;
      if (file.session.dirty) { this.error = 'closeFailed'; return; }
      const ids = [...this.files.keys()], index = ids.indexOf(id);
      const nextActive = this.activeId !== id ? this.activeId : ids[index + 1] || ids[index - 1] || null;
      const nextOrder = this.cachedOrder.filter(value => value !== file.cacheId);
      // Persist removal before discarding the in-memory document.
      writeCachedWorkspace({ ids: nextOrder, activeId: nextActive ? this.files.get(nextActive)?.cacheId || null : null }, this.options.accountId ? `user:${this.options.accountId}` : this.options.localGuest ? 'guest' : undefined);
      this.cachedOrder = nextOrder; this.activeId = nextActive;
      this.files.delete(id); file.session.dispose(); URL.revokeObjectURL(file.view.url);
      if (file.view.versionUpdate) URL.revokeObjectURL(file.view.versionUpdate.url);
      if (file.cacheId) void removeCachedFile(file.cacheId).catch(() => {});
    } catch { this.error = 'closeCacheFailed'; }
    finally { if (this.current(token)) { this.busy = false; this.loadController = null; this.emit(); } }
  }
  retrySave() { return this.active?.session.flush(); }
  combineRemote() { return this.active?.session.combineRemote(); }
  flushAll() { return Promise.allSettled([...this.files.values()].map(file => file.session.flush())); }
  async reloadRemote() {
    const file = this.active;
    if (file?.answerController) {
      file.generation++; file.answerController.abort(); file.answerController = undefined;
      file.view.answeringId = undefined; file.view.answerError = undefined; this.emit();
    }
    try { await file?.session.reloadRemote(); }
    catch { this.error = 'restoreFailed'; this.emit(); }
  }
  dispose() {
    this.disposed = true; this.operation++; this.loadController?.abort(); this.pending.clear();
    for (const file of this.files.values()) { file.answerController?.abort(); file.session.dispose(); URL.revokeObjectURL(file.view.url); if (file.view.versionUpdate) URL.revokeObjectURL(file.view.versionUpdate.url); }
    this.files.clear();
  }
}
