import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CachedReadingFile, CachedWorkspace } from '../libs/reading/file-cache';
import { cacheReadingFile } from '../libs/reading/file-cache';
import type { ReadingImportSnapshot } from '../libs/reading/import-model';
import type { ReadingDocument } from '../libs/reading/session';
import { emptyReadingState } from '../libs/reading/session';
const cache = vi.hoisted(() => ({ records: new Map<string, CachedReadingFile>(), pointer: { ids: [], activeId: null } as CachedWorkspace }));
vi.mock('../libs/reading/file-cache', () => ({
  cacheReadingFile: vi.fn(async (file: File, documentId: string, context: Partial<CachedReadingFile> = {}) => { const id = crypto.randomUUID(); cache.records.set(id, { id, documentId, name: file.name, type: file.type, blob: file, ...context }); return id; }),
  loadCachedFile: vi.fn(async (id: string) => cache.records.get(id) || null),
  removeCachedFile: vi.fn(async (id: string) => { cache.records.delete(id); }),
  readCachedWorkspace: vi.fn(() => structuredClone(cache.pointer)),
  writeCachedWorkspace: vi.fn((value: CachedWorkspace) => { cache.pointer = structuredClone(value); }),
}));
import { ReadingWorkspace, type WorkspaceView } from '../libs/reading/workspace';
const ids = ['a'.repeat(64), 'b'.repeat(64)];
const storage = () => { const map = new Map<string, string>(); return { getItem: (key: string) => map.get(key) || null, setItem: (key: string, value: string) => map.set(key, value), removeItem: (key: string) => map.delete(key) }; };
const documents = () => ids.map((id, index): ReadingDocument => ({ id, title: `${index}.pdf`, fingerprint: id, format: 'pdf', revision: 0, state: emptyReadingState() }));
let workspace: ReadingWorkspace, view: WorkspaceView, docs: ReadingDocument[];
let failSave: string | null;
let snapshot: ReadingImportSnapshot | undefined;
let delayedAnswer: (() => Promise<Response>) | undefined;
let delayedQuestion: (() => Promise<Response>) | undefined;
beforeEach(() => {
  vi.mocked(cacheReadingFile).mockReset().mockImplementation(async (file, documentId, context = {}) => {
    const id = crypto.randomUUID();
    cache.records.set(id, { id, documentId, name: file.name, type: file.type, blob: file, ...context });
    return id;
  });
  vi.useFakeTimers(); vi.stubGlobal('localStorage', storage()); vi.stubGlobal('sessionStorage', storage());
  cache.records.clear(); cache.pointer = { ids: [], activeId: null }; docs = documents(); snapshot = undefined; failSave = null; delayedQuestion = undefined; delayedAnswer = undefined;
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:${crypto.randomUUID()}`);
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/parse')) {
      const index = (init?.body as File).name.startsWith('b') ? 1 : 0;
      return new Response(JSON.stringify({ document: docs[index], scope: 'account', snapshot }));
    }
    if (url.endsWith('/answer')) return delayedAnswer ? delayedAnswer() : Response.json({ answer: 'grounded answer' });
    if (url.endsWith('/questions')) return delayedQuestion ? delayedQuestion() : new Response(JSON.stringify({ questions: [{ question: 'question', referenceAnswer: 'answer' }] }));
    const index = docs.findIndex(document => url.split('?')[0].endsWith(document.id));
    if (init?.method === 'PUT') {
      if (failSave === docs[index].id) return new Response('{}', { status: 503 });
      const payload = JSON.parse(init.body as string);
      docs[index] = { ...docs[index], revision: payload.revision + 1, state: payload.state };
    }
    return new Response(JSON.stringify({ document: docs[index], scope: 'account', snapshot }));
  }));
  workspace = new ReadingWorkspace(value => { view = value; });
});
afterEach(async () => { await workspace.flushAll(); workspace.dispose(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const files = () => [new File(['a'], 'a.pdf'), new File(['b'], 'b.pdf')];
describe('multiple open reading documents', () => {
  it('restores a results backup locally without uploading it or duplicating cards', async () => {
    workspace.dispose();
    workspace = new ReadingWorkspace(value => { view = value; }, { accountId: 'account-a' });
    await workspace.open([new File(['A private source for backup.'], 'backup.txt')]);
    workspace.selection('A private source for backup.', 1, 0);
    const cardId = workspace.createAskCard()!;
    workspace.updateCard(cardId, { question: 'Preserve this draft' });
    workspace.toggleMark();
    await workspace.flushAll();
    const backup = workspace.exportActiveBackup();
    workspace.updateState({ cards: [], marks: [] }, true);
    const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher);
    workspace.restoreActiveBackup(backup);
    await workspace.flushAll();
    expect(view.files[0].reading.document.state.cards[0].question).toBe('Preserve this draft');
    expect(view.files[0].reading.document.state.marks).toHaveLength(1);
    workspace.restoreActiveBackup(backup);
    await workspace.flushAll();
    expect(view.files[0].reading.document.state.cards).toHaveLength(1);
    expect(view.files[0].reading.status).toBe('local');
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('does not apply a default changed during an import to that in-flight import', async () => {
    workspace.dispose();
    workspace = new ReadingWorkspace(value => { view = value; }, { accountId: 'account-a' });
    const cacheFile = vi.mocked(cacheReadingFile);
    const original = cacheFile.getMockImplementation()!;
    cacheFile.mockImplementationOnce(async (...args) => {
      const id = await original(...args);
      workspace.setDefaultSyncMode('progress');
      return id;
    });
    const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher);
    await workspace.open([new File(['Original local import permission.'], 'in-flight.txt')]);
    expect(workspace.defaultSyncMode).toBe('progress');
    expect(view.files[0].reading.document.state.syncMode).toBe('local');
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('requires confirmation before associating a same-fingerprint cloud document', async () => {
    workspace.dispose();
    workspace = new ReadingWorkspace(value => { view = value; }, { accountId: 'account-a' });
    await workspace.open([new File(['Association source.'], 'associate.txt')]);
    const localId = view.files[0].id;
    workspace.selection('Association source.', 1, 0);
    const cardId = workspace.createAskCard()!;
    workspace.updateCard(cardId, { question: 'Keep this local draft' });
    await workspace.flushAll();
    const candidate = { ...view.files[0].reading.document, import: undefined, id: 'c'.repeat(64), state: { ...emptyReadingState(), syncMode: 'progress' as const } };
    let registration = 0;
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/reading/documents' && init?.method === 'POST') {
        registration++;
        return registration === 1 ? Response.json({ code: 'association_required', candidate }, { status: 409 }) : Response.json({ document: candidate });
      }
      if (init?.method === 'PUT') return Response.json({ document: { ...candidate, state: JSON.parse(init.body as string).state, revision: 1 } });
      return Response.json({ document: candidate });
    });
    vi.stubGlobal('fetch', fetcher);
    await workspace.setSyncMode('progress', localId);
    expect(view.files[0].reading.document.id).toBe(localId);
    expect(view.files[0].associationCandidate?.id).toBe(candidate.id);
    await workspace.confirmAssociation(localId);
    expect(view.files[0].id).toBe(candidate.id);
    expect(view.files[0].reading.document.id).toBe(candidate.id);
    expect(view.files[0].reading.document.state.syncMode).toBe('progress');
    expect(fetcher.mock.calls.filter(call => call[0] === '/api/reading/documents' && call[1]?.method === 'POST')).toHaveLength(2);
    await workspace.flushAll();
    const adopted = view.files[0].reading.document;
    expect(adopted.state.cards[0].question).toBe('Keep this local draft');
    expect(adopted.state.cards[0].sourceReference?.snapshotId).toBe(adopted.import?.snapshotId);
    expect(fetcher.mock.calls.some(call => call[0] === `/api/reading/documents/${candidate.id}` && call[1]?.method === 'PUT')).toBe(true);
    expect(cache.pointer.ids).toEqual([...cache.records.keys()]);
    workspace.updateCard(cardId, { question: 'Edit after adoption' });
    await workspace.flushAll();
    const stored = JSON.parse(localStorage.getItem(`reading-device-document-v1:account-a:${candidate.id}`)!);
    expect(stored.document.state.cards[0].question).toBe('Edit after adoption');
    expect(stored.snapshot.documentId).toBe(candidate.id);
    workspace.dispose();
    workspace = new ReadingWorkspace(value => { view = value; }, { accountId: 'account-a' });
    vi.stubGlobal('fetch', vi.fn(() => { throw new Error('offline'); }));
    await workspace.restore();
    expect(view.files[0].id).toBe(candidate.id);
    expect(view.files[0].reading.document.state.cards[0].question).toBe('Edit after adoption');
  });
  it('keeps the original workspace when an association cannot persist its original', async () => {
    workspace.dispose();
    workspace = new ReadingWorkspace(value => { view = value; }, { accountId: 'account-a' });
    await workspace.open([new File(['Association storage failure.'], 'associate.txt')]);
    const localId = view.files[0].id;
    const pointer = structuredClone(cache.pointer);
    const candidate = { ...view.files[0].reading.document, import: undefined, id: 'c'.repeat(64), state: { ...emptyReadingState(), syncMode: 'progress' as const } };
    let registrations = 0;
    vi.stubGlobal('fetch', vi.fn(async () => ++registrations === 1 ? Response.json({ code: 'association_required', candidate }, { status: 409 }) : Response.json({ document: candidate })));
    await workspace.setSyncMode('progress', localId);
    vi.mocked(cacheReadingFile).mockRejectedValueOnce(new Error('quota exceeded'));
    await workspace.confirmAssociation(localId);
    expect(view.files[0].id).toBe(localId);
    expect(view.files[0].error).toBe('syncFailed');
    expect(cache.pointer).toEqual(pointer);
    expect([...cache.records.values()].map(file => file.documentId)).toEqual([localId]);
  });
  it('ignores an association registration that completes after account disposal', async () => {
    workspace.dispose();
    workspace = new ReadingWorkspace(value => { view = value; }, { accountId: 'account-a' });
    await workspace.open([new File(['Association lifecycle.'], 'associate.txt')]);
    const localId = view.files[0].id;
    const candidate = { ...view.files[0].reading.document, import: undefined, id: 'c'.repeat(64), state: { ...emptyReadingState(), syncMode: 'progress' as const } };
    let resolve!: (response: Response) => void;
    let started!: () => void;
    const requested = new Promise<void>(done => { started = done; });
    let registrations = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      if (++registrations === 1) return Response.json({ code: 'association_required', candidate }, { status: 409 });
      started();
      return new Promise<Response>(done => { resolve = done; });
    }));
    await workspace.setSyncMode('progress', localId);
    const adopting = workspace.confirmAssociation(localId);
    await requested;
    workspace.dispose();
    resolve(Response.json({ document: candidate }));
    await adopting;
    expect(localStorage.getItem(`reading-device-document-v1:account-a:${candidate.id}`)).toBeNull();
    expect([...cache.records.values()].map(file => file.documentId)).toEqual([localId]);
  });
  it('applies the saved default only to newly imported files and preserves existing overrides', async () => {
    workspace.dispose();
    workspace = new ReadingWorkspace(value => { view = value; }, { accountId: 'account-a' });
    const oldFile = new File(['Old private file.'], 'old.txt');
    await workspace.open([oldFile]);
    const oldId = view.files[0].id;
    workspace.setDefaultSyncMode('progress');
    expect(view.files[0].reading.document.state.syncMode).toBe('local');
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      const payload = JSON.parse(init!.body as string);
      return Response.json({ document: url === '/api/reading/documents' ? { ...payload, revision: 0 } : { revision: payload.revision + 1, state: payload.state } });
    });
    vi.stubGlobal('fetch', fetcher);
    await workspace.open([new File(['New file with explicit default permission.'], 'new.txt')]);
    await workspace.flushAll();
    expect(view.files.find(file => file.name === 'new.txt')!.reading.document.state.syncMode).toBe('progress');
    expect(fetcher).toHaveBeenCalledTimes(2);
    await workspace.close(oldId);
    fetcher.mockClear();
    await workspace.open([oldFile]);
    expect(view.files.find(file => file.name === 'old.txt')!.reading.document.state.syncMode).toBe('local');
    expect(fetcher).not.toHaveBeenCalled();
    workspace.dispose();
    workspace = new ReadingWorkspace(value => { view = value; }, { accountId: 'account-a' });
    expect(workspace.defaultSyncMode).toBe('progress');
  });
  it('uploads the device snapshot and original only after full sync is enabled', async () => {
    workspace.dispose();
    workspace = new ReadingWorkspace(value => { view = value; }, { accountId: 'account-a' });
    const original = new File(['The private original bytes.'], 'full.txt', { type: 'text/plain' });
    await workspace.open([original]);
    const document = view.files[0].reading.document;
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/reading/documents') return Response.json({ document });
      if (url.startsWith('blob:')) return new Response(original);
      if (url.endsWith('/file')) return Response.json({ storageKey: 'owned/original' });
      const payload = JSON.parse(init!.body as string);
      return Response.json({ document: { ...document, revision: payload.revision + 1, state: payload.state } });
    });
    vi.stubGlobal('fetch', fetcher);
    await workspace.setSyncMode('full');
    const registration = JSON.parse(fetcher.mock.calls[0][1]!.body as string);
    expect(registration.snapshot.content.blocks[0].text).toBe('The private original bytes.');
    expect(fetcher.mock.calls[3][0]).toBe(`/api/reading/documents/${document.id}/file`);
    expect(await (fetcher.mock.calls[3][1]!.body as Blob).text()).toBe('The private original bytes.');
    expect(view.files[0].reading.document.storageKey).toBe('owned/original');
  });
  it('does not upload an original after cloud deletion is detected during full-sync state save', async () => {
    workspace.dispose();
    workspace = new ReadingWorkspace(value => { view = value; }, { accountId: 'account-a' });
    await workspace.open([new File(['Private original after cloud deletion.'], 'local.txt')]);
    const document = view.files[0].reading.document;
    const fetcher = vi.fn(async (url: string) => url === '/api/reading/documents' ? Response.json({ document }) : new Response('{}', { status: 404 }));
    vi.stubGlobal('fetch', fetcher);
    await workspace.setSyncMode('full');
    expect(view.files[0].reading.document.state.syncMode).toBe('local');
    expect(view.files[0].reading.cloudUnavailable).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls.some(([url]) => url.endsWith('/file') || url.startsWith('blob:'))).toBe(false);
    const stored = JSON.parse(localStorage.getItem(`reading-device-document-v1:account-a:${document.id}`)!);
    expect(stored.registered).toBe(false);
    expect(stored.document.state.syncMode).toBe('local');
  });
  it('does not re-enable cloud sync when an older registration finishes after stopping sync', async () => {
    workspace.dispose();
    workspace = new ReadingWorkspace(value => { view = value; }, { accountId: 'account-a' });
    await workspace.open([new File(['Private bytes.'], 'local.txt')]);
    const document = view.files[0].reading.document;
    let finish!: (response: Response) => void;
    const fetcher = vi.fn(() => new Promise<Response>(resolve => { finish = resolve; }));
    vi.stubGlobal('fetch', fetcher);
    const enabling = workspace.setSyncMode('progress');
    await workspace.setSyncMode('local');
    finish(Response.json({ document }));
    await enabling;
    expect(view.files[0].reading.document.state.syncMode).toBe('local');
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(workspace.dirty).toBe(false);
  });
  it('keeps account imports and reading results on device and restores them offline', async () => {
    workspace.dispose();
    const fetcher = vi.fn(() => { throw new Error('network forbidden'); });
    vi.stubGlobal('fetch', fetcher);
    workspace = new ReadingWorkspace(value => { view = value; }, { accountId: 'account-a' });
    await workspace.open([new File(['A local account passage.'], 'account.txt')]);
    const id = view.files[0].id;
    workspace.selection('A local account passage.', 1, 0);
    workspace.toggleMark();
    const cardId = workspace.createAskCard()!;
    workspace.updateCard(cardId, { question: 'Local draft question' });
    await workspace.flushAll();
    expect(view.files[0].reading.status).toBe('local');
    workspace.dispose();
    vi.stubGlobal('sessionStorage', storage());
    workspace = new ReadingWorkspace(value => { view = value; }, { accountId: 'account-a' });
    await workspace.restore();
    expect(view.files[0].id).toBe(id);
    expect(view.files[0].reading.document.state.marks).toHaveLength(1);
    expect(view.files[0].reading.document.state.cards[0].question).toBe('Local draft question');
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('does not reveal another account local originals or results', async () => {
    workspace.dispose();
    workspace = new ReadingWorkspace(value => { view = value; }, { accountId: 'account-a' });
    await workspace.open([new File(['Private account A passage.'], 'private.txt')]);
    workspace.dispose();
    const fetcher = vi.fn(() => { throw new Error('network forbidden'); });
    vi.stubGlobal('fetch', fetcher);
    workspace = new ReadingWorkspace(value => { view = value; }, { accountId: 'account-b' });
    await workspace.restore();
    expect(view.files).toHaveLength(0);
    expect(cache.records.size).toBe(1);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('registers metadata and saves results without sending a snapshot when progress sync is enabled', async () => {
    workspace.dispose();
    workspace = new ReadingWorkspace(value => { view = value; }, { accountId: 'account-a' });
    await workspace.open([new File(['A private full document body.'], 'local.txt')]);
    const document = view.files[0].reading.document;
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/reading/documents') return Response.json({ document });
      const payload = JSON.parse(init!.body as string);
      return Response.json({ document: { ...document, state: payload.state, revision: payload.revision + 1 } });
    });
    vi.stubGlobal('fetch', fetcher);
    await workspace.setSyncMode('progress');
    await workspace.flushAll();
    expect(fetcher).toHaveBeenCalledTimes(2);
    const registration = JSON.parse(fetcher.mock.calls[0][1]!.body as string);
    expect(registration.syncMode).toBe('progress');
    expect(registration.snapshot).toBeUndefined();
    expect(JSON.stringify(fetcher.mock.calls)).not.toContain('A private full document body.');
    expect(view.files[0].reading.status).toBe('saved');
  });
  it('answers a local-only card without uploading that card or requiring a cloud record', async () => {
    docs[0].state.syncMode = 'local';
    await workspace.open([files()[0]]);
    workspace.selection('A private selected passage.', 1, 0);
    const cardId = workspace.createAskCard()!;
    workspace.updateCard(cardId, { question: 'What does this mean?' });
    const fetcher = vi.mocked(fetch);
    fetcher.mockClear();
    await workspace.answerCard(cardId);
    await workspace.flushAll();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][0]).toBe('/api/reading/answer');
    expect(JSON.parse(fetcher.mock.calls[0][1]!.body as string)).toEqual({ question: 'What does this mean?', sourceText: 'A private selected passage.' });
    expect(view.files[0].reading.document.state.cards[0].referenceAnswer).toBe('grounded answer');
    expect(view.files[0].reading.status).toBe('local');
  });
  it('opens and restores guest text entirely on device with the network unavailable', async () => {
    workspace.dispose();
    const fetcher = vi.fn(() => { throw new Error('network unavailable'); });
    vi.stubGlobal('fetch', fetcher);
    workspace = new ReadingWorkspace(value => { view = value; }, { localGuest: true });
    await workspace.open([new File(['A private offline passage.'], 'private.txt', { type: 'text/plain' })]);
    expect(view.files).toHaveLength(1);
    expect(view.files[0].content?.blocks[0].text).toBe('A private offline passage.');
    const id = view.files[0].id;
    expect(id).toMatch(/^[0-9a-f]{64}$/);
    workspace.dispose();
    workspace = new ReadingWorkspace(value => { view = value; }, { localGuest: true });
    await workspace.restore();
    expect(view.files).toHaveLength(1);
    expect(view.files[0].id).toBe(id);
    expect(view.files[0].content?.blocks[0].text).toBe('A private offline passage.');
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('reopens ephemeral guest files without creating account records', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ document: docs[0], scope: 'guest' })));
    await workspace.open([files()[0]]);
    workspace.dispose();
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response('{}', { status: 404 }))
      .mockResolvedValueOnce(Response.json({ document: docs[0], scope: 'guest' }));
    vi.stubGlobal('fetch', fetcher);
    workspace = new ReadingWorkspace(value => { view = value; });
    await workspace.restore();
    expect(view.files).toHaveLength(1);
    expect(view.files[0].scope).toBe('guest');
    expect(fetcher.mock.calls[1][0]).toBe('/api/reading/parse');
    expect(fetcher.mock.calls[1][1].headers['X-Reading-Guest-Only']).toBe('1');
    expect(workspace.dirty).toBe(false);
  });
  it('retains a guest original without importing it when the account changes', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ document: docs[0], scope: 'guest' })));
    await workspace.open([files()[0]]);
    const cachedId = cache.pointer.ids[0];
    workspace.dispose();
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(new Response('{}', { status: 404 }))
      .mockResolvedValueOnce(Response.json({ code: 'account_changed' }, { status: 409 })));
    workspace = new ReadingWorkspace(value => { view = value; });
    await workspace.restore();
    expect(view.files).toHaveLength(0);
    expect(view.restoreFailed).toBe(true);
    expect(cache.records.has(cachedId)).toBe(true);
  });
  it('lets guests browse without saving and blocks creation of reading results', async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({ document: docs[0], scope: 'guest' }));
    vi.stubGlobal('fetch', fetcher);
    await workspace.open([files()[0]]);
    fetcher.mockClear();
    workspace.updateState({ currentPage: 5, scale: 1.5 });
    workspace.selection('selected passage', 5, 10);
    workspace.toggleMark();
    expect(view.files[0].error).toBe('loginRequired');
    expect(workspace.createAskCard()).toBeUndefined();
    await workspace.generate('no reference');
    await workspace.flushAll();
    expect(view.files[0].reading.document.state).toMatchObject({ currentPage: 5, scale: 1.5, cards: [] });
    expect(view.files[0].reading.document.state.marks).toBeUndefined();
    expect(workspace.dirty).toBe(false);
    expect(localStorage.getItem(`reading-draft-v1:${ids[0]}`)).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('downloads and verifies a cloud original before showing its cards', async () => {
    const blob = new Blob(['cloud original'], { type: 'application/pdf' });
    const hash = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
    docs[0].fingerprint = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
    docs[0].state.syncMode = 'full';
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(Response.json({ document: docs[0], scope: 'account' }))
      .mockResolvedValueOnce(Response.json({ url: 'https://storage.test/original' }))
      .mockResolvedValueOnce(new Response(blob)));
    await workspace.openCloudDocument(ids[0]);
    expect(view.files).toHaveLength(1);
    expect(view.files[0].scope).toBe('account');
    expect(view.activeId).toBe(ids[0]);
    expect(await cache.records.get(cache.pointer.ids[0])!.blob.text()).toBe('cloud original');
  });
  it('keeps reading results hidden when a cloud original fails verification', async () => {
    docs[0].state.syncMode = 'full';
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(Response.json({ document: docs[0], scope: 'account' }))
      .mockResolvedValueOnce(Response.json({ url: 'https://storage.test/original' }))
      .mockResolvedValueOnce(new Response('different original')));
    await workspace.openCloudDocument(ids[0]);
    expect(view.files).toHaveLength(0);
    expect(cache.records.size).toBe(0);
    expect(view.error).toBe('restoreFailed');
  });
  it('retains local original bytes when the cloud document becomes unavailable', async () => {
    await workspace.open([files()[0]]);
    const cachedId = cache.pointer.ids[0];
    workspace.dispose();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 404 })));
    workspace = new ReadingWorkspace(value => { view = value; });
    await workspace.restore();
    expect(view.files).toEqual([]);
    expect(view.restoreFailed).toBe(true);
    expect(cache.records.has(cachedId)).toBe(true);
    expect(await cache.records.get(cachedId)!.blob.text()).toBe('a');
    expect(cache.pointer.ids).toContain(cachedId);
  });
  it('uses frozen blocks instead of reparsing text and binds new questions to the snapshot', async () => {
    docs[0].format = 'txt';
    snapshot = { documentId: ids[0], snapshotId: 'c'.repeat(64), modelVersion: 1, parser: { id: 'reading-txt', version: '1' }, createdAt: new Date().toISOString(), source: { kind: 'file', name: 'a.txt', format: 'txt', fingerprint: ids[0], mediaType: 'text/plain', byteLength: 4 }, content: { title: 'Frozen title', blocks: [{ id: 'p-1', paragraph: 1, text: 'Persisted original passage', kind: 'paragraph' }] }, resources: [] };
    docs[0].import = { snapshotId: snapshot.snapshotId, modelVersion: 1, parser: snapshot.parser };
    // These bytes would fail the current decoder; the stored snapshot remains readable.
    await workspace.open([new File([new Uint8Array([0, 0, 0])], 'a.txt')]);
    expect(view.files[0].content!.blocks).toEqual(snapshot.content.blocks);
    workspace.selection('Persisted original passage', 1, 0); await workspace.generate('reference'); await workspace.flushAll();
    expect(docs[0].state.cards[0].sourceReference).toEqual({ snapshotId: snapshot.snapshotId, locator: { kind: 'block', blockId: 'p-1', paragraph: 1 } });
    workspace.dispose(); workspace = new ReadingWorkspace(value => { view = value; }); await workspace.restore();
    expect(view.files[0].content!.blocks).toEqual(snapshot.content.blocks);
    snapshot = undefined; workspace.dispose(); workspace = new ReadingWorkspace(value => { view = value; }); await workspace.restore();
    expect(view.files).toEqual([]); expect(view.restoreFailed).toBe(true);
  });
  it('imports relative Markdown images from a folder, adds them to an already-open document and restores the cache', async () => {
    docs[0].format = 'markdown';
    const file = new File(['# Folder\n\n![Diagram](images/a.png)\n\nRead the illustrated explanation.'], 'a.md');
    Object.defineProperty(file, 'webkitRelativePath', { value: 'book/a.md' });
    const image = new File([new Uint8Array([137,80,78,71])], 'a.png');
    Object.defineProperty(image, 'webkitRelativePath', { value: 'book/images/a.png' });
    await workspace.open([file]);
    expect(Object.keys(view.files[0].content!.assets!)).toEqual([]);
    workspace.updateState({ currentPage: 2 });
    await workspace.openFolder([file, image]);
    expect(view.files).toHaveLength(1);
    expect(view.files[0].content!.assets!['book/images/a.png'].type).toBe('image/png');
    await workspace.flushAll();
    workspace.dispose(); workspace = new ReadingWorkspace(value => { view = value; }); await workspace.restore();
    expect(view.files[0].content!.basePath).toBe('book/a.md');
    expect(view.files[0].content!.assets!['book/images/a.png'].bytes).toEqual(new Uint8Array([137,80,78,71]));
    expect(view.files[0].reading.document.state.currentPage).toBe(2);
  });
  it('parses and restores non-PDF content independently of answer edits', async () => {
    docs[0].format = 'markdown'; docs[1].format = 'txt';
    const uploaded = [new File(['# Reading\n\nA paragraph about active recall and comprehension.'], 'a.md'), new File(['First line\nSecond line\n\nAnother paragraph for reading.'], 'b.txt')];
    await workspace.open(uploaded);
    expect(view.files[0].content?.blocks[0]).toMatchObject({ kind: 'heading', text: 'Reading' });
    expect(view.files[1].content?.blocks[0].text).toBe('First line\nSecond line');
    const content = view.files[0].content;
    workspace.select(ids[0]); workspace.selection('A paragraph about active recall and comprehension.', 2, 0);
    await workspace.generate('reference'); workspace.updateCard(view.files[0].reading.document.state.cards[0].id, { answer: 'draft' });
    await workspace.flushAll();
    expect(view.files[0].content).toBe(content);
    workspace.dispose(); workspace = new ReadingWorkspace(value => { view = value; }); await workspace.restore();
    expect(view.files[0].content?.blocks).toEqual(content?.blocks);
    expect(view.files[0].reading.document.state.cards[0]).toMatchObject({ page: 2, answer: 'draft' });
    expect(view.files[1].reading.document.format).toBe('txt');
  });
  it('keeps independent states and deduplicates an already open document', async () => {
    await workspace.open(files()); expect(view.files).toHaveLength(2);
    workspace.select(ids[0]); workspace.updateState({ currentPage: 3, scale: 2 });
    workspace.selection('selected passage for document a', 3, 45);
    workspace.select(ids[1]); workspace.updateState({ currentPage: 2, scale: 1.5 });
    await workspace.flushAll();
    expect(docs[0].state).toMatchObject({ currentPage: 3, scale: 2 });
    expect(docs[1].state).toMatchObject({ currentPage: 2, scale: 1.5 });
    workspace.updateState({ currentPage: 4 }, false, ids[0]); await workspace.flushAll();
    expect(docs[0].state.currentPage).toBe(4); expect(docs[1].state.currentPage).toBe(2);
    await workspace.open([files()[0]]);
    expect(view.files).toHaveLength(2); expect(view.activeId).toBe(ids[0]);
    expect(view.files[0].selectedText).toContain('document a');
    await workspace.generate('reference'); await workspace.flushAll();
    expect(docs[0].state.cards[0].page).toBe(3);
  });
  it('saves generated questions to their original file after switching, and discards closed-file responses', async () => {
    await workspace.open(files()); workspace.select(ids[0]);
    workspace.selection('selected passage long enough to generate questions', 1, 20);
    let finish!: (response: Response) => void;
    delayedQuestion = () => new Promise(resolve => { finish = resolve; });
    const generating = workspace.generate('reference'); workspace.select(ids[1]);
    finish(new Response(JSON.stringify({ questions: [{ question: 'belongs to a', referenceAnswer: 'answer' }] })));
    await generating; await workspace.flushAll();
    expect(docs[0].state.cards[0].question).toBe('belongs to a'); expect(docs[1].state.cards).toEqual([]);
    workspace.select(ids[0]); const late = workspace.generate('reference');
    await workspace.close(ids[0]); finish(new Response(JSON.stringify({ questions: [{ question: 'too late', referenceAnswer: 'answer' }] })));
    await late;
    expect(view.files.map(file => file.id)).toEqual([ids[1]]);
    expect(docs[0].state.cards).toHaveLength(1);
  });
  it('keeps a background generation failure on the originating file', async () => {
    await workspace.open(files()); workspace.select(ids[0]);
    workspace.selection('selected passage for document a', 1, 10);
    let finish!: (response: Response) => void;
    delayedQuestion = () => new Promise(resolve => { finish = resolve; });
    const generation = workspace.generate('reference'); workspace.select(ids[1]);
    finish(new Response('{}', { status: 503 })); await generation;
    expect(view.error).toBeNull(); expect(view.files[0].error).toBe('generateFailed'); expect(view.files[1].error).toBeNull();
  });
  it('blocks only the failed document from closing and still closes another file', async () => {
    await workspace.open(files()); workspace.select(ids[0]); workspace.updateState({ currentPage: 5 });
    failSave = ids[0]; await workspace.close(ids[0]);
    expect(view.error).toBe('closeFailed'); expect(view.files).toHaveLength(2); expect(workspace.dirty).toBe(true);
    await workspace.close(ids[1]); expect(view.files.map(file => file.id)).toEqual([ids[0]]);
    failSave = null; await workspace.flushAll(); await workspace.close();
    expect(view.files).toEqual([]); expect(cache.pointer.ids).toEqual([]);
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
  });
  it('restores file order and active selection, retaining closed files only on the server', async () => {
    await workspace.open(files()); workspace.select(ids[0]);
    workspace.dispose(); workspace = new ReadingWorkspace(value => { view = value; });
    await workspace.restore();
    expect(view.files.map(file => file.id)).toEqual(ids); expect(view.activeId).toBe(ids[0]);
    await workspace.close(ids[0]);
    expect(view.activeId).toBe(ids[1]); expect(cache.pointer.ids).toHaveLength(1);
    expect(docs).toHaveLength(2);
  });
});

describe('tab selection during web refresh', () => {
  for (const result of ['new', 'unchanged', 'failed', 'images'] as const) {
    it(`preserves the user's selected tab after ${result} refresh completion`, async () => {
      await workspace.open([files()[1]]);
      const source = { kind: 'web' as const, url: 'https://articles.test/story', finalUrl: 'https://articles.test/story', fetchedAt: new Date().toISOString(), fingerprint: ids[0] };
      const webSnapshot: ReadingImportSnapshot = { documentId: ids[0], snapshotId: 'c'.repeat(64), modelVersion: 1, parser: { id: 'reading-web', version: '1' }, createdAt: new Date().toISOString(), source, content: { title: 'Web', blocks: [{ id: 'p-1', paragraph: 1, kind: 'paragraph', text: 'Saved web passage' }] }, resources: [] };
      const webDocument: ReadingDocument = { ...docs[0], format: 'web', import: { snapshotId: webSnapshot.snapshotId, modelVersion: 1, parser: webSnapshot.parser } };
      const originalFetch = vi.mocked(fetch).getMockImplementation()!;
      let finish!: (response: Response) => void, requested!: () => void;
      const waiting = new Promise<void>(resolve => { requested = resolve; });
      let refreshing = false;
      const nextId = 'd'.repeat(64), snapshotId = 'e'.repeat(64);
      const nextSnapshot = { ...webSnapshot, documentId: nextId, snapshotId, resources: result === 'images' ? [{ path: 'cover', mediaType: 'image/png', byteLength: 1, fingerprint: 'f'.repeat(64) }] : [] };
      const nextDocument = { ...webDocument, id: nextId, fingerprint: nextId, import: { snapshotId, modelVersion: 1, parser: webSnapshot.parser } };
      const response = () => new Response(JSON.stringify({ document: result === 'unchanged' ? webDocument : nextDocument, snapshot: result === 'unchanged' ? webSnapshot : nextSnapshot, scope: 'account', versions: [] }));
      vi.mocked(fetch).mockImplementation(async (input, init) => {
        const url = String(input);
        if (url === '/api/reading/web') {
          if (!refreshing) return new Response(JSON.stringify({ document: webDocument, snapshot: webSnapshot, scope: 'account', versions: [] }));
          if (result === 'images') return response();
          requested(); return new Promise(resolve => { finish = resolve; });
        }
        if (url.endsWith('/images/cover')) { requested(); return new Promise(resolve => { finish = resolve; }); }
        return originalFetch(input, init);
      });
      await workspace.openWeb(source.url); refreshing = true;
      const refresh = workspace.openWeb(source.url, ids[0]); await waiting;
      expect(view.refreshingId).toBe(ids[0]); expect(view.busy).toBe(true);
      workspace.select(ids[1]); expect(view.activeId).toBe(ids[1]);
      finish(result === 'failed' ? new Response(JSON.stringify({ code: 'fetch_failed' }), { status: 422 }) : result === 'images' ? new Response(new Uint8Array([137])) : response());
      await refresh;
      expect(view.activeId).toBe(ids[1]); expect(view.refreshingId).toBeNull(); expect(view.busy).toBe(false);
      expect(cache.pointer.activeId).toBe([...cache.records.values()].find(record => record.documentId === ids[1])?.id);
      if (result === 'failed') { expect(view.error).toBeNull(); expect(view.files.find(file => file.id === ids[0])?.loadError).toBe('webFetchFailed'); }
      if (result === 'new' || result === 'images') expect(view.files.some(file => file.id === nextId)).toBe(true);
    });
  }
});

it('shows a local loading tab immediately, cancels it, retries it, and ignores a late upload response', async () => {
  const original = vi.mocked(fetch).getMockImplementation()!;
  let finish!: (response: Response) => void, signal!: AbortSignal;
  let first = true;
  vi.mocked(fetch).mockImplementation(async (url, init) => {
    if (String(url).endsWith('/parse') && first) { first = false; signal = init!.signal as AbortSignal; return new Promise(resolve => { finish = resolve; }); }
    return original(url, init);
  });
  const opening = workspace.open([files()[0]]);
  expect(view.pendingTabs).toHaveLength(1); expect(view.pendingTabs[0].status).toBe('loading');
  const id = view.pendingTabs[0].id; expect(view.activeId).toBe(id);
  workspace.cancelLoad(id); expect(signal.aborted).toBe(true); expect(view.busy).toBe(false); expect(view.pendingTabs[0].status).toBe('cancelled');
  await workspace.retryLoad(id); expect(view.files).toHaveLength(1); expect(view.pendingTabs).toHaveLength(0); expect(view.activeId).toBe(ids[0]);
  finish(new Response(JSON.stringify({ document: docs[1], scope: 'account' }))); await opening;
  expect(view.files.map(file => file.id)).toEqual([ids[0]]); expect(view.activeId).toBe(ids[0]);
});

it('keeps failed imports in their own tab and closes them without discarding valid documents', async () => {
  await workspace.open([files()[0]]);
  const original = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementation(async (url, init) => String(url).endsWith('/parse') ? new Response(JSON.stringify({ code: 'invalid_file' }), { status: 422 }) : original(url, init));
  await workspace.open([new File(['bad'], 'broken.epub')]);
  expect(view.pendingTabs[0]).toMatchObject({ name: 'broken.epub', status: 'error', error: 'invalidFile' });
  expect(view.error).toBeNull(); expect(view.files).toHaveLength(1);
  await workspace.close(view.pendingTabs[0].id);
  expect(view.pendingTabs).toEqual([]); expect(view.activeId).toBe(ids[0]);
});

it('keeps independent green marks and saves one-shot manual question answers', async () => {
  await workspace.open([new File(['a'], 'a.pdf')]);
  const ranges = [{ page: 1, start: 3, end: 10, text: 'passage' }];
  workspace.selection('passage', 1, 12, ids[0], ranges); workspace.toggleMark(); await workspace.retrySave();
  expect(view.files[0].reading.document.state.marks?.[0].sourceRanges).toEqual(ranges);
  const id = workspace.createAskCard()!;
  expect(view.files[0].reading.document.state.cards[0].favorite).toBe(false);
  workspace.updateCard(id, { question: 'What does this mean?' }); await workspace.answerCard(id); await workspace.retrySave();
  expect(view.files[0].reading.document.state.cards[0]).toMatchObject({ mode: 'ask', question: 'What does this mean?', referenceAnswer: 'grounded answer', favorite: true, sourceRanges: ranges });
  workspace.updateCard(id, { favorite: false }, true); await workspace.retrySave();
  expect(view.files[0].reading.document.state.marks).toHaveLength(1);
  workspace.toggleMark(); await workspace.retrySave(); expect(docs[0].state.marks).toEqual([]);
});
it('keeps manual answers on their origin and discards late results after closing', async () => {
  await workspace.open([new File(['a'], 'a.pdf'), new File(['b'], 'b.pdf')]); workspace.select(ids[0]);
  workspace.selection('source text', 1, 12); const id = workspace.createAskCard()!; workspace.updateCard(id, { question: 'Question?' });
  let finish!: (response: Response) => void; delayedAnswer = () => new Promise(resolve => { finish = resolve; });
  const answering = workspace.answerCard(id); await vi.waitFor(() => expect(finish).toBeTypeOf('function')); workspace.select(ids[1]);
  finish(Response.json({ answer: 'Answer for a' })); await answering;
  expect(view.activeId).toBe(ids[1]); expect(view.files[0].reading.document.state.cards[0].referenceAnswer).toBe('Answer for a'); expect(view.files[1].reading.document.state.cards).toEqual([]);
  workspace.select(ids[0]); workspace.selection('another source', 1, 4); const second = workspace.createAskCard()!; workspace.updateCard(second, { question: 'Second?' });
  finish = undefined as unknown as typeof finish;
  const late = workspace.answerCard(second); await vi.waitFor(() => expect(finish).toBeTypeOf('function')); await workspace.close(ids[0]); finish(Response.json({ answer: 'Too late' })); await late;
  expect(view.files).toHaveLength(1); expect(view.activeId).toBe(ids[1]);
});
it('cancels a pending manual answer before loading the remote state', async () => {
  await workspace.open([new File(['a'], 'a.pdf')]);
  workspace.selection('source text', 1, 12); const id = workspace.createAskCard()!; workspace.updateCard(id, { question: 'Question?' });
  let finish!: (response: Response) => void;
  delayedAnswer = () => new Promise(resolve => { finish = resolve; });
  const answering = workspace.answerCard(id); await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
  await workspace.reloadRemote(); expect(view.files[0].answeringId).toBeUndefined();
  finish(Response.json({ answer: 'Stale answer' })); await answering;
  expect(view.files[0].reading.document.state.cards[0].referenceAnswer).toBe('');
});

it('creates a separate local version and retains the previous original, identity and marks', async () => {
  workspace.dispose();
  workspace = new ReadingWorkspace(value => { view = value; }, { accountId: 'account-a' });
  const request = vi.fn(); vi.stubGlobal('fetch', request);
  await workspace.open([new File(['An exact quote.'], 'version-old.txt')]);
  const previous = view.files[0];
  workspace.selection('An exact quote.', 1, 0); workspace.toggleMark();
  await workspace.flushAll();
  const oldState = structuredClone(view.files[0].reading.document.state);
  workspace.setDefaultSyncMode('full');
  await workspace.prepareFileVersion(new File(['Introduction.\n\nAn exact quote.'], 'version-new.txt'));
  expect(view.files).toHaveLength(1);
  expect(view.files[0].versionUpdate?.items[0].status).toBe('matched');
  const item = view.files[0].versionUpdate!.items[0];
  await workspace.confirmFileVersion([`${item.kind}:${item.id}`]);
  expect(view.files).toHaveLength(2);
  const next = view.files.find(file => file.id !== previous.id)!;
  expect(next.reading.document.state.syncMode).toBe('local');
  expect(next.reading.document.state.identity?.documentId).toBe(oldState.identity?.documentId);
  expect(next.reading.document.state.identity?.contentVersionId).not.toBe(oldState.identity?.contentVersionId);
  expect(next.reading.document.state.marks?.[0].page).toBe(2);
  expect(view.files.find(file => file.id === previous.id)!.reading.document.state).toEqual(oldState);
  expect(cache.records.size).toBe(2);
  expect(request).not.toHaveBeenCalled();
});

it('persists manually relocated cards and marks with provenance while retaining their originals', async () => {
  workspace.dispose();
  workspace = new ReadingWorkspace(value => { view = value; }, { accountId: 'account-a' });
  await workspace.open([new File(['Previous quotation.'], 'old.txt')]);
  workspace.selection('Previous quotation.', 1, 8);
  workspace.createAskCard(); workspace.toggleMark();
  await workspace.flushAll();
  const old = structuredClone(view.files[0].reading.document);
  await workspace.prepareFileVersion(new File(['Replacement quotation.'], 'new.txt'));
  const previewUrl = view.files[0].versionUpdate!.url;
  const resultIds = [`card:${old.state.cards[0].id}`, `mark:${old.state.marks![0].id}`];
  const manual = resultIds.map(id => ({ id, quote: 'Replacement quotation.', page: 1, top: 12, ranges: [{ page: 1, start: 0, end: 22, text: 'Replacement quotation.' }] }));
  await workspace.confirmFileVersion(resultIds, old.id, manual);
  const current = view.files.find(file => file.id === view.activeId)!.reading.document;
  expect(current.state.cards[0]).toMatchObject({ sourceText: 'Replacement quotation.', relocatedFrom: { recordId: old.id, resultId: old.state.cards[0].id, method: 'manual' } });
  expect(current.state.marks![0]).toMatchObject({ sourceText: 'Replacement quotation.', relocatedFrom: { recordId: old.id, resultId: old.state.marks![0].id, method: 'manual' } });
  expect(view.files.find(file => file.id === old.id)!.reading.document.state).toEqual(old.state);
  expect(URL.revokeObjectURL).toHaveBeenCalledWith(previewUrl);
  workspace.dispose();
  workspace = new ReadingWorkspace(value => { view = value; }, { accountId: 'account-a' });
  await workspace.restore();
  expect(view.files.find(file => file.id === current.id)!.reading.document.state).toEqual(current.state);
});

it('releases replacement preview URLs on replacement, cancel and account disposal', async () => {
  workspace.dispose();
  workspace = new ReadingWorkspace(value => { view = value; }, { accountId: 'account-a' });
  await workspace.open([new File(['Previous quotation.'], 'old.txt')]);
  await workspace.prepareFileVersion(new File(['First replacement.'], 'first.txt'));
  const first = view.files[0].versionUpdate!.url;
  await workspace.prepareFileVersion(new File(['Second replacement.'], 'second.txt'));
  expect(URL.revokeObjectURL).toHaveBeenCalledWith(first);
  const second = view.files[0].versionUpdate!.url;
  workspace.cancelFileVersion();
  expect(URL.revokeObjectURL).toHaveBeenCalledWith(second);
  await workspace.prepareFileVersion(new File(['Third replacement.'], 'third.txt'));
  const third = view.files[0].versionUpdate!.url;
  workspace.dispose();
  expect(URL.revokeObjectURL).toHaveBeenCalledWith(third);
});

it('leaves the source and preview intact when storing the replacement original fails', async () => {
  workspace.dispose();
  workspace = new ReadingWorkspace(value => { view = value; }, { accountId: 'account-a' });
  await workspace.open([new File(['Old original.'], 'old.txt')]);
  await workspace.prepareFileVersion(new File(['New original.'], 'new.txt'));
  vi.mocked(cacheReadingFile).mockRejectedValueOnce(new Error('quota'));
  await expect(workspace.confirmFileVersion([])).rejects.toThrow('quota');
  expect(view.files).toHaveLength(1);
  expect(view.files[0].versionUpdate?.name).toBe('new.txt');
  expect(view.files[0].name).toBe('old.txt');
  workspace.cancelFileVersion();
  expect(view.files[0].versionUpdate).toBeUndefined();
});

it('rejects unchanged bytes, wrong formats and guest version creation', async () => {
  workspace.dispose();
  workspace = new ReadingWorkspace(value => { view = value; }, { accountId: 'account-a' });
  await workspace.open([new File(['Old original.'], 'old.txt')]);
  await expect(workspace.prepareFileVersion(new File(['Old original.'], 'renamed.txt'))).rejects.toThrow('invalid_version_target');
  await expect(workspace.prepareFileVersion(new File(['New original.'], 'new.md'))).rejects.toThrow('invalid_version_target');
  expect(view.files).toHaveLength(1); expect(view.busy).toBe(false);
  workspace.dispose();
  workspace = new ReadingWorkspace(value => { view = value; }, { localGuest: true });
  await workspace.open([new File(['Old original.'], 'old.txt')]);
  await expect(workspace.prepareFileVersion(new File(['Changed.'], 'changed.txt'))).rejects.toThrow('version_unavailable');
});
