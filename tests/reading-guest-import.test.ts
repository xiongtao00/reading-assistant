import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  owner: { id: 'guest:browser', scope: 'guest' },
  find: vi.fn(), get: vi.fn(), open: vi.fn(), save: vi.fn(), getImport: vi.fn(),
  parse: vi.fn(), version: vi.fn(),
}));
vi.mock('@/components/reading/server-owner', () => ({
  readingOwner: async () => mocks.owner,
  allowReadingWrite: () => true,
  readingJson: (value: unknown, status = 200) => Response.json(value, { status }),
}));
vi.mock('@libs/reading/documents', () => ({
  fileFingerprint: () => 'a'.repeat(64), documentId: () => 'b'.repeat(64),
  findReadingDocumentByFingerprint: mocks.find, getReadingDocument: mocks.get,
  openReadingDocument: mocks.open, setReadingStorageKey: vi.fn(),
}));
vi.mock('@libs/reading/imports', () => ({
  getReadingImport: mocks.getImport, saveReadingImport: mocks.save,
  createReadingImportSnapshot: (documentId: string, source: unknown, content: unknown) => ({
    documentId, source, content, snapshotId: 'c'.repeat(64), modelVersion: 1, parser: { id: 'reading-txt', version: '1' },
  }),
}));
vi.mock('@libs/reading/import-parser.server', () => ({ parseReadingImport: mocks.parse }));
vi.mock('@libs/reading/versions.server', () => ({ ensureReadingVersion: mocks.version }));
import { POST } from '../apps/next-app/app/api/reading/parse/route';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.owner = { id: 'guest:browser', scope: 'guest' };
  mocks.parse.mockResolvedValue({ title: 'Notes', blocks: [{ id: 'p1', text: 'Private text' }] });
});
const request = (headers = {}) => new Request('http://localhost/api/reading/parse', {
  method: 'POST', headers: { 'Content-Type': 'text/plain', 'X-File-Name': 'notes.txt', ...headers }, body: 'Private text',
});

describe('guest file imports', () => {
  it('returns an ephemeral document without reading or writing cloud records', async () => {
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ scope: 'guest', document: { revision: 0, state: { cards: [] } }, snapshot: { content: { blocks: [{ text: 'Private text' }] } } });
    for (const spy of [mocks.find, mocks.get, mocks.open, mocks.getImport, mocks.save, mocks.version]) expect(spy).not.toHaveBeenCalled();
  });
  it('does not turn a cached guest file into an account document after login', async () => {
    mocks.owner = { id: 'user:account', scope: 'account' };
    const response = await POST(request({ 'X-Reading-Guest-Only': '1' }));
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ code: 'account_changed' });
    expect(mocks.parse).not.toHaveBeenCalled();
    expect(mocks.open).not.toHaveBeenCalled();
  });
});
