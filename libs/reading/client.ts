import type { ReadingDocument, ReadingState } from './session';

export type ReadingClientOptions = { baseUrl?: string; fetcher?: typeof fetch };
export type ReadingClientError = Error & { code?: string; status: number };

export function createReadingClient(options: ReadingClientOptions = {}) {
  const fetcher = options.fetcher || fetch;
  const baseUrl = options.baseUrl || '';
  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    const response = await fetcher(`${baseUrl}${path}`, { ...init, headers: { Accept: 'application/json', ...init?.headers } });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = Object.assign(new Error(payload.message || payload.code || `Request failed: ${response.status}`), { code: payload.code, status: response.status }) as ReadingClientError;
      throw error;
    }
    return payload as T;
  }
  return {
    listDocuments: () => request<{ books: ReadingDocument[] }>('/api/reading/books'),
    getDocument: (id: string, snapshot = false) => request<{ document: ReadingDocument; snapshot?: unknown }>(`/api/reading/documents/${encodeURIComponent(id)}${snapshot ? '?snapshot=1' : ''}`),
    saveDocument: (id: string, revision: number, state: ReadingState) => request<{ document: ReadingDocument; persisted?: boolean }>(`/api/reading/documents/${encodeURIComponent(id)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision, state }) }),
    uploadOriginal: (id: string, file: Blob) => request<{ storageKey: string; size: number }>(`/api/reading/documents/${encodeURIComponent(id)}/file`, { method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream' }, body: file }),
    trashDocument: (id: string) => request<{ status: 'trashed'; restoreDays: number }>(`/api/reading/documents/${encodeURIComponent(id)}/trash`, { method: 'DELETE' }),
    restoreDocument: (id: string) => request<{ status: 'restored' }>(`/api/reading/documents/${encodeURIComponent(id)}/trash`, { method: 'POST' }),
  };
}
