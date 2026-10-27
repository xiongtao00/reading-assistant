import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CachedReadingFile, CachedWorkspace } from '../libs/reading/file-cache';
import type { ReadingDocument } from '../libs/reading/session';
import { emptyReadingState } from '../libs/reading/session';
const cache = vi.hoisted(() => ({ records: new Map<string, CachedReadingFile>(), pointer: { ids: [], activeId: null } as CachedWorkspace }));
vi.mock('../libs/reading/file-cache', () => ({
  cacheReadingFile: vi.fn(async (file: File, documentId: string) => { const id = crypto.randomUUID(); cache.records.set(id, { id, documentId, name: file.name, type: file.type, blob: file }); return id; }),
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
let delayedQuestion: (() => Promise<Response>) | undefined;
beforeEach(() => {
  vi.useFakeTimers(); vi.stubGlobal('localStorage', storage()); vi.stubGlobal('sessionStorage', storage());
  cache.records.clear(); cache.pointer = { ids: [], activeId: null }; docs = documents(); failSave = null; delayedQuestion = undefined;
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:${crypto.randomUUID()}`);
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/parse')) {
      const index = (init?.body as File).name.startsWith('b') ? 1 : 0;
      return new Response(JSON.stringify({ document: docs[index], scope: 'guest' }));
    }
    if (url.endsWith('/questions')) return delayedQuestion ? delayedQuestion() : new Response(JSON.stringify({ questions: [{ question: 'question', referenceAnswer: 'answer' }] }));
    const index = docs.findIndex(document => url.endsWith(document.id));
    if (init?.method === 'PUT') {
      if (failSave === docs[index].id) return new Response('{}', { status: 503 });
      const payload = JSON.parse(init.body as string);
      docs[index] = { ...docs[index], revision: payload.revision + 1, state: payload.state };
    }
    return new Response(JSON.stringify({ document: docs[index], scope: 'guest' }));
  }));
  workspace = new ReadingWorkspace(value => { view = value; });
});
afterEach(async () => { await workspace.flushAll(); workspace.dispose(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const files = () => [new File(['a'], 'a.pdf'), new File(['b'], 'b.pdf')];
describe('multiple open reading documents', () => {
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
