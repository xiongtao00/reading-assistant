import { describe, expect, it, vi } from 'vitest';
import { createReadingClient } from '../libs/reading/client';
import { emptyReadingState } from '../libs/reading/session';

describe('reading client', () => {
  it('checks downloaded original content and keeps account credentials away from storage', async () => {
    const bytes = new TextEncoder().encode('original');
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const fingerprint = Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('');
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ url: 'https://storage.test/original?signature=secret' })))
      .mockResolvedValueOnce(new Response(bytes));
    const blob = await createReadingClient({ fetcher }).downloadOriginal('doc', fingerprint);
    expect(await blob.text()).toBe('original');
    expect(fetcher.mock.calls[1][1]).toEqual({ credentials: 'omit' });
  });
  it('rejects an original that differs from the document fingerprint', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ url: 'https://storage.test/original' })))
      .mockResolvedValueOnce(new Response('changed'));
    await expect(createReadingClient({ fetcher }).downloadOriginal('doc', '0'.repeat(64))).rejects.toThrow('fingerprint mismatch');
  });
  it('normalizes API requests and exposes structured errors', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ code: 'login_required' }), { status: 401 }));
    const client = createReadingClient({ baseUrl: 'https://reader.test', fetcher });
    await expect(client.listDocuments()).rejects.toMatchObject({ code: 'login_required', status: 401 });
    expect(fetcher).toHaveBeenCalledWith('https://reader.test/api/reading/books', expect.objectContaining({ headers: { Accept: 'application/json' } }));
  });

  it('serializes document state for native and web callers alike', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ document: { id: 'doc' }, persisted: false }), { status: 200 }));
    const client = createReadingClient({ fetcher });
    await client.saveDocument('doc', 3, emptyReadingState());
    expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toMatchObject({ revision: 3, state: { currentPage: 1 } });
  });
});
