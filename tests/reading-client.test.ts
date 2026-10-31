import { describe, expect, it, vi } from 'vitest';
import { createReadingClient } from '../libs/reading/client';
import { emptyReadingState } from '../libs/reading/session';

describe('reading client', () => {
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
