import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReadingAutosave, type ReadingView } from '../libs/reading/autosave';
import { emptyReadingState, type ReadingDocument } from '../libs/reading/session';
const storage = () => {
  const values = new Map<string,string>();
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) };
};
const document = (): ReadingDocument => ({ id: 'doc-a', title: 'test.pdf', fingerprint: 'hash', format: 'pdf', revision: 0, state: emptyReadingState() });
const response = (revision: number) => new Response(JSON.stringify({ document: { ...document(), revision } }), { status: 200 });
beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('localStorage', storage()); vi.stubGlobal('sessionStorage', storage()); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
describe('durable autosave queue', () => {
  it('reuses one operation ID when a save is retried', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(new Response('{}', { status: 503 }))
      .mockResolvedValueOnce(response(1));
    vi.stubGlobal('fetch', fetch);
    const session = new ReadingAutosave({ ...document(), state: { ...emptyReadingState(), syncMode: 'progress' } }, () => {});
    session.update({ ...session.document.state, currentPage: 4 });
    await session.flush();
    await session.flush();
    const first = JSON.parse(fetch.mock.calls[0][1].body);
    const second = JSON.parse(fetch.mock.calls[1][1].body);
    expect(first.operationId).toMatch(/[0-9a-f-]{36}/i);
    expect(second.operationId).toBe(first.operationId);
  });
  it.each([404, 410])('retains the latest draft locally and stops uploading after cloud access returns %s', async status => {
    const fetch = vi.fn().mockResolvedValue(new Response('{}', { status })); vi.stubGlobal('fetch', fetch);
    const session = new ReadingAutosave({ ...document(), state: { ...emptyReadingState(), syncMode: 'progress' } }, () => {});
    session.update({ ...session.document.state, currentPage: 8 });
    await session.flush();
    expect(session.document.state).toMatchObject({ syncMode: 'local', currentPage: 8 });
    expect(session.status).toBe('local'); expect(session.dirty).toBe(false);
    expect(JSON.parse(localStorage.getItem('reading-draft-v1:doc-a')!).state.syncMode).toBe('local');
    session.update({ ...session.document.state, currentPage: 9 });
    await session.flush();
    expect(fetch).toHaveBeenCalledTimes(1);
    fetch.mockResolvedValue(response(1));
    const restored = new ReadingAutosave(document(), () => {});
    await restored.flush();
    expect(restored.document.state).toMatchObject({ syncMode: 'local', currentPage: 9 });
    expect(fetch).toHaveBeenCalledTimes(1);
    restored.update({ ...restored.document.state, syncMode: 'progress' });
    await restored.flush();
    expect(fetch).toHaveBeenCalledTimes(2); expect(restored.status).toBe('saved');
  });
  it('retains edits made while a missing-cloud save was in flight', async () => {
    let finish!: (response: Response) => void;
    const fetch = vi.fn().mockImplementation(() => new Promise(resolve => { finish = resolve; })); vi.stubGlobal('fetch', fetch);
    const session = new ReadingAutosave(document(), () => {});
    session.update({ ...session.document.state, currentPage: 3 }, true);
    session.update({ ...session.document.state, currentPage: 9 });
    finish(new Response('{}', { status: 404 }));
    await session.flush();
    expect(session.document.state).toMatchObject({ currentPage: 9, syncMode: 'local' });
    expect(JSON.parse(localStorage.getItem('reading-draft-v1:doc-a')!).state.currentPage).toBe(9);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('can stop sync during a conflict without losing the local draft', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response('{}', { status: 409 })); vi.stubGlobal('fetch', fetch);
    const session = new ReadingAutosave(document(), () => {});
    session.update({ ...session.document.state, currentPage: 6 }); await session.flush();
    expect(session.status).toBe('conflict');
    session.update({ ...session.document.state, syncMode: 'local' }); await session.flush();
    expect(session.status).toBe('local'); expect(session.dirty).toBe(false);
    expect(session.document.state.currentPage).toBe(6); expect(fetch).toHaveBeenCalledTimes(1);
  });
  it.each([401, 409, 503])('keeps a local sync-stop choice after an older request fails with %s', async status => {
    let finish!: (value: Response) => void;
    const fetch = vi.fn().mockImplementation(() => new Promise(resolve => { finish = resolve; })); vi.stubGlobal('fetch', fetch);
    const session = new ReadingAutosave(document(), () => {});
    session.update({ ...session.document.state, currentPage: 6 }, true);
    session.update({ ...session.document.state, syncMode: 'local', currentPage: 9 });
    finish(new Response('{}', { status })); await session.flush();
    expect(session.status).toBe('local'); expect(session.dirty).toBe(false);
    expect(session.document.state).toMatchObject({ currentPage: 9, syncMode: 'local' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it.each(['reload', 'combine'] as const)('keeps a draft locally when %s discovers cloud removal', async operation => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response('{}', { status: 409 })).mockResolvedValue(new Response('{}', { status: 404 })); vi.stubGlobal('fetch', fetch);
    let view!: ReadingView;
    const session = new ReadingAutosave(document(), value => { view = value; });
    session.update({ ...session.document.state, currentPage: 7 }); await session.flush();
    if (operation === 'reload') await session.reloadRemote(); else await session.combineRemote();
    expect(view.cloudUnavailable).toBe(true);
    expect(view.document.state).toMatchObject({ currentPage: 7, syncMode: 'local' });
    expect(view.status).toBe('local');
  });
  it('ignores a late cloud reload after the user stops sync and edits locally', async () => {
    let finish!: (value: Response) => void;
    const fetch = vi.fn().mockResolvedValueOnce(new Response('{}', { status: 409 }))
      .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    vi.stubGlobal('fetch', fetch);
    const session = new ReadingAutosave(document(), () => {});
    session.update({ ...session.document.state, currentPage: 6 }); await session.flush();
    const reload = session.reloadRemote();
    session.update({ ...session.document.state, syncMode: 'local', currentPage: 9 }); await session.flush();
    finish(Response.json({ document: { ...document(), revision: 5, state: { ...emptyReadingState(), currentPage: 2 } } }));
    await reload;
    expect(session.document.state).toMatchObject({ syncMode: 'local', currentPage: 9 });
    expect(session.status).toBe('local');
  });
  it('keeps both result sets and saves against the freshly fetched revision after explicit conflict resolution', async () => {
    const mark = { id: crypto.randomUUID(), sourceText: 'local selection', page: 1 };
    const remote = { ...document(), revision: 5, state: { ...emptyReadingState(), marks: [{ id: crypto.randomUUID(), sourceText: 'remote selection', page: 2 }] } };
    const fetch = vi.fn().mockResolvedValueOnce(new Response('', { status: 409 }))
      .mockResolvedValueOnce(Response.json({ document: remote })).mockResolvedValueOnce(response(6));
    vi.stubGlobal('fetch', fetch);
    const session = new ReadingAutosave(document(), () => {});
    session.update({ ...session.document.state, currentPage: 8, marks: [mark] });
    await session.flush(); expect(session.status).toBe('conflict');
    await session.combineRemote();
    const payload = JSON.parse(fetch.mock.calls[2][1].body);
    expect(payload.revision).toBe(5);
    expect(payload.state.marks.map((value: { sourceText: string }) => value.sourceText)).toEqual(['remote selection', 'local selection']);
    expect(payload.state.currentPage).toBe(8); expect(session.status).toBe('saved');
  });
  it('preserves the conflict draft if remote content does not match', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response('', { status: 409 }))
      .mockResolvedValueOnce(Response.json({ document: { ...document(), fingerprint: 'changed', revision: 4 } }));
    vi.stubGlobal('fetch', fetch);
    const session = new ReadingAutosave(document(), () => {});
    session.update({ ...session.document.state, currentPage: 8 }); await session.flush();
    await session.combineRemote();
    expect(session.status).toBe('conflict'); expect(session.document.state.currentPage).toBe(8);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it('does not restore drafts or accept edits for a read-only guest session', async () => {
    localStorage.setItem('reading-draft-v1:doc-a', JSON.stringify({ baseRevision: 0, state: { ...emptyReadingState(), currentPage: 9 } }));
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
    const session = new ReadingAutosave(document(), () => {}, false);
    expect(session.document.state.currentPage).toBe(1);
    session.update({ ...session.document.state, currentPage: 7 });
    session.browse({ currentPage: 3, scale: 1.5 });
    await session.flush();
    expect(session.document.state.currentPage).toBe(3);
    expect(session.dirty).toBe(false);
    expect(JSON.parse(localStorage.getItem('reading-draft-v1:doc-a')!).state.currentPage).toBe(9);
    expect(fetch).not.toHaveBeenCalled();
  });
  it('saves local-only edits without sending them and restores after a browser restart', async () => {
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
    const localDocument = { ...document(), state: { ...emptyReadingState(), syncMode: 'local' as const } };
    const session = new ReadingAutosave(localDocument, () => {});
    session.update({ ...session.document.state, currentPage: 7 });
    await session.flush();
    expect(fetch).not.toHaveBeenCalled();
    expect(session.status).toBe('local');
    expect(session.dirty).toBe(false);
    vi.stubGlobal('sessionStorage', storage());
    const restored = new ReadingAutosave(localDocument, () => {});
    await restored.flush();
    expect(restored.document.state.currentPage).toBe(7);
    expect(restored.status).toBe('local');
    expect(fetch).not.toHaveBeenCalled();
  });
  it('retains unsaved local changes when storage is full', async () => {
    vi.stubGlobal('sessionStorage', { ...storage(), setItem: () => { throw new Error('quota'); } });
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
    const session = new ReadingAutosave(document(), () => {});
    session.update({ ...session.document.state, syncMode: 'local', currentPage: 4 });
    await session.flush();
    expect(session.status).toBe('error');
    expect(session.dirty).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  });
  it('uploads the retained local state when cloud sync is explicitly enabled', async () => {
    const fetch = vi.fn().mockResolvedValue(response(1)); vi.stubGlobal('fetch', fetch);
    const session = new ReadingAutosave(document(), () => {});
    session.update({ ...session.document.state, syncMode: 'local', currentPage: 8 });
    await session.flush();
    session.update({ ...session.document.state, syncMode: 'progress' });
    await session.flush();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fetch.mock.calls[0][1].body).state).toMatchObject({ syncMode: 'progress', currentPage: 8 });
    expect(session.status).toBe('saved');
  });
  it('debounces edits and saves the latest draft', async () => {
    const fetch = vi.fn().mockResolvedValue(response(1)); vi.stubGlobal('fetch', fetch);
    let view: ReadingView | undefined;
    const session = new ReadingAutosave(document(), value => { view = value; });
    session.update({ ...session.document.state, currentPage: 2 });
    session.update({ ...session.document.state, currentPage: 3 });
    expect(fetch).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(500);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fetch.mock.calls[0][1].body).state.currentPage).toBe(3);
    expect(view?.status).toBe('saved');
  });
  it('serializes an edit made during a save using the returned revision', async () => {
    let finish!: (value: Response) => void;
    const fetch = vi.fn().mockImplementationOnce(() => new Promise(resolve => { finish = resolve; })).mockResolvedValueOnce(response(2));
    vi.stubGlobal('fetch', fetch);
    const session = new ReadingAutosave(document(), () => {});
    session.update({ ...session.document.state, currentPage: 2 }, true);
    session.update({ ...session.document.state, currentPage: 4 });
    finish(response(1)); await vi.advanceTimersByTimeAsync(0);
    expect(fetch).toHaveBeenCalledTimes(2);
    const second = JSON.parse(fetch.mock.calls[1][1].body);
    expect(second.revision).toBe(1); expect(second.state.currentPage).toBe(4);
    expect(session.status).toBe('saved');
  });
  it('flush waits for all queued edits before a file can close', async () => {
    let first!: (value: Response) => void; let second!: (value: Response) => void;
    const fetch = vi.fn().mockImplementationOnce(() => new Promise(resolve => { first = resolve; }))
      .mockImplementationOnce(() => new Promise(resolve => { second = resolve; }));
    vi.stubGlobal('fetch', fetch);
    const session = new ReadingAutosave(document(), () => {});
    session.update({ ...session.document.state, currentPage: 2 }, true);
    session.update({ ...session.document.state, currentPage: 3 });
    let finished = false;
    const drain = session.flush().then(() => { finished = true; });
    first(response(1)); await vi.advanceTimersByTimeAsync(0);
    expect(fetch).toHaveBeenCalledTimes(2); expect(finished).toBe(false);
    second(response(2)); await drain;
    expect(session.dirty).toBe(false); expect(finished).toBe(true);
  });
  it('keeps failed changes across a reload and retries successfully', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    const session = new ReadingAutosave(document(), () => {});
    session.update({ ...session.document.state, currentPage: 9 }); await session.flush();
    expect(session.status).toBe('error');
    const restored = new ReadingAutosave(document(), () => {});
    expect(restored.document.state.currentPage).toBe(9);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(1)));
    await restored.flush(); expect(restored.status).toBe('saved');
    expect(new ReadingAutosave({ ...document(), revision: 1, state: restored.document.state }, () => {}).status).toBe('saved');
  });
  it('never overwrites a newer server revision on restore or retry', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 409 })));
    const session = new ReadingAutosave(document(), () => {});
    session.update({ ...session.document.state, currentPage: 3 }); await session.flush();
    expect(session.status).toBe('conflict');
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
    const restored = new ReadingAutosave({ ...document(), revision: 1 }, () => {});
    await restored.flush(); expect(fetch).not.toHaveBeenCalled();
    expect(restored.document.state.currentPage).toBe(3); expect(restored.status).toBe('conflict');
  });
  it('keeps drafts for another document isolated when responses arrive late', async () => {
    let finish!: (value: Response) => void;
    vi.stubGlobal('fetch', vi.fn().mockImplementationOnce(() => new Promise(resolve => { finish = resolve; })));
    const first = new ReadingAutosave(document(), () => {});
    first.update({ ...first.document.state, currentPage: 5 }, true); first.dispose();
    const next = new ReadingAutosave({ ...document(), id: 'doc-b' }, () => {});
    finish(response(1)); await vi.advanceTimersByTimeAsync(0);
    expect(next.document.state.currentPage).toBe(1); expect(next.document.revision).toBe(0);
  });
  it('a late response never deletes a reopened session draft for the same document', async () => {
    let finish!: (value: Response) => void;
    vi.stubGlobal('fetch', vi.fn().mockImplementationOnce(() => new Promise(resolve => { finish = resolve; })));
    const old = new ReadingAutosave(document(), () => {});
    old.update({ ...old.document.state, currentPage: 2 }, true); old.dispose();
    const reopened = new ReadingAutosave(document(), () => {});
    reopened.update({ ...reopened.document.state, currentPage: 9 });
    finish(response(1)); await vi.advanceTimersByTimeAsync(0);
    expect(JSON.parse(sessionStorage.getItem('reading-draft-v1:doc-a')!).state.currentPage).toBe(9);
    expect(JSON.parse(localStorage.getItem('reading-draft-v1:doc-a')!).state.currentPage).toBe(9);
  });
  it('continues server saving and reports when local storage is unavailable', async () => {
    vi.stubGlobal('sessionStorage', { ...storage(), setItem: () => { throw new Error('quota'); } });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(1)));
    const session = new ReadingAutosave(document(), () => {});
    session.update({ ...session.document.state, currentPage: 2 });
    expect(session.localBackupAvailable).toBe(false);
    await session.flush(); expect(session.status).toBe('saved');
  });
});
