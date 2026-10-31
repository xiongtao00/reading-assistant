import type { ReadingDocument, ReadingState } from './session';

export type ReadingClientOptions = { baseUrl?: string; fetcher?: typeof fetch };
export type ReadingClientError = Error & { code?: string; status: number };
export type ReadingCloudEntry = Pick<ReadingDocument, 'id' | 'title' | 'format'> & { downloadable: boolean };
export type ReadingTrashEntry = Pick<ReadingDocument, 'id' | 'title' | 'format'> & { purgeAt: string };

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
    listCloudDocuments: () => request<{ books: ReadingCloudEntry[] }>('/api/reading/books?summary=1'),
    listTrashedDocuments: () => request<{ books: ReadingTrashEntry[] }>('/api/reading/books?trash=1'),
    getDocument: (id: string, snapshot = false) => request<{ document: ReadingDocument; snapshot?: unknown }>(`/api/reading/documents/${encodeURIComponent(id)}${snapshot ? '?snapshot=1' : ''}`),
    saveDocument: (id: string, revision: number, state: ReadingState) => request<{ document: ReadingDocument; persisted?: boolean }>(`/api/reading/documents/${encodeURIComponent(id)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision, state }) }),
    uploadOriginal: (id: string, file: Blob) => request<{ storageKey: string; size: number }>(`/api/reading/documents/${encodeURIComponent(id)}/file`, { method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream' }, body: file }),
    async downloadOriginal(id: string, fingerprint: string): Promise<Blob> {
      const signed = await request<{ url: string; expiresAt: string }>(`/api/reading/documents/${encodeURIComponent(id)}/file`);
      const url = new URL(signed.url);
      if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) throw new Error('Invalid original download URL');
      // Signed storage URLs authorize the download; never forward account credentials.
      const response = await fetcher(url.href, { credentials: 'omit' });
      if (!response.ok) throw Object.assign(new Error('Original download failed'), { status: response.status });
      const blob = await response.blob();
      const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
      const actual = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
      if (actual !== fingerprint) throw new Error('Original content fingerprint mismatch');
      return blob;
    },
    trashDocument: (id: string) => request<{ status: 'trashed'; restoreDays: number }>(`/api/reading/documents/${encodeURIComponent(id)}/trash`, { method: 'DELETE' }),
    restoreDocument: (id: string) => request<{ status: 'restored' }>(`/api/reading/documents/${encodeURIComponent(id)}/trash`, { method: 'POST' }),
  };
}
