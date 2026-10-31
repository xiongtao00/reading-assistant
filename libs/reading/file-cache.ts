/** Browser-only cache of open files. Server ownership is checked before display. */
const databaseName = 'reading-files-v1';
const storeName = 'files';
const activeKey = 'reading-active-file-v1';
const workspaceKey = 'reading-workspace-v2';
export type CachedWorkspace = { ids: string[]; activeId: string | null };
export type CachedReadingResource = { path: string; blob: Blob; type: string };
export type ReadingFileContext = { resources?: CachedReadingResource[]; path?: string; scope?: 'guest' | 'account'; ownerId?: string };
export type CachedReadingFile = ReadingFileContext & { id: string; documentId: string; name: string; type: string; blob: Blob };

async function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName, { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('File cache is blocked'));
  });
}
async function operation<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await database();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(storeName, mode);
      const request = run(transaction.objectStore(storeName));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error || new Error('File cache transaction aborted'));
      transaction.onerror = () => reject(transaction.error);
    });
  } finally { db.close(); }
}
export function activeFileId() { return sessionStorage.getItem(activeKey); }
export function activateFile(id: string) { sessionStorage.setItem(activeKey, id); }
export function deactivateFile() { sessionStorage.removeItem(activeKey); }
export async function cacheReadingFile(file: File, documentId: string, context: ReadingFileContext = {}): Promise<string> {
  const id = crypto.randomUUID();
  await operation('readwrite', store => store.put({ id, documentId, name: file.name, type: file.type, blob: file, ...context } satisfies CachedReadingFile));
  return id;
}
export async function removeCachedFile(id: string) { await operation('readwrite', store => store.delete(id)); }
export async function loadCachedFile(id: string): Promise<CachedReadingFile | null> {
  const cached = await operation<CachedReadingFile | undefined>('readonly', store => store.get(id));
  if (!cached || !(cached.blob instanceof Blob) || !/^[0-9a-f]{64}$/.test(cached.documentId) || typeof cached.name !== 'string') {
    return null;
  }
  return cached;
}

export async function loadActiveFile(): Promise<CachedReadingFile | null> {
  const id = activeFileId();
  return id ? loadCachedFile(id) : null;
}
export function readCachedWorkspace(namespace?: string): CachedWorkspace {
  const key = namespace ? `${workspaceKey}:${namespace}` : workspaceKey;
  // Legacy entries still require server ownership checks in workspace.restore.
  const raw = sessionStorage.getItem(key) || (namespace ? localStorage.getItem(key) || sessionStorage.getItem(workspaceKey) : null);
  if (raw) {
    const value = JSON.parse(raw) as CachedWorkspace;
    if (!Array.isArray(value.ids) || !value.ids.every(id => typeof id === 'string') ||
        (value.activeId !== null && typeof value.activeId !== 'string')) throw new Error('Invalid workspace cache');
    const ids = [...new Set(value.ids)];
    return { ids, activeId: ids.includes(value.activeId || '') ? value.activeId : ids.at(-1) || null };
  }
  const legacyId = namespace ? null : activeFileId();
  return { ids: legacyId ? [legacyId] : [], activeId: legacyId };
}
export function writeCachedWorkspace(value: CachedWorkspace, namespace?: string) {
  const key = namespace ? `${workspaceKey}:${namespace}` : workspaceKey;
  if (value.ids.length) sessionStorage.setItem(key, JSON.stringify(value));
  else sessionStorage.removeItem(key);
  if (namespace) {
    if (value.ids.length) localStorage.setItem(key, JSON.stringify(value));
    else localStorage.removeItem(key);
  }
  deactivateFile();
}
