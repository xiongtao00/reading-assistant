import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ loggedIn: true, register: vi.fn(), saveSnapshot: vi.fn(), validateSnapshot: vi.fn(), version: vi.fn() }));
vi.mock('@/components/reading/server-owner', () => ({
  allowReadingWrite: () => true,
  requireReadingAccount: async () => mocks.loggedIn ? null : Response.json({ code: 'login_required' }, { status: 401 }),
  readingOwner: async () => ({ id: 'user:a', scope: 'account' }),
  readingJson: (value: unknown, status = 200) => Response.json(value, { status }),
}));
vi.mock('@libs/reading/documents', () => ({ registerSyncedReadingDocument: mocks.register }));
vi.mock('@libs/reading/imports', () => ({ saveDeviceReadingSnapshot: mocks.saveSnapshot, validateDeviceReadingSnapshot: mocks.validateSnapshot }));
vi.mock('@libs/reading/versions.server', () => ({ ensureReadingVersion: mocks.version }));
import { POST } from '../apps/next-app/app/api/reading/documents/route';
const input = { id: 'a'.repeat(64), fingerprint: 'b'.repeat(64), title: 'Private file', format: 'txt', syncMode: 'progress' };
const request = (body: unknown, headers: Record<string, string> = {}) => new Request('http://localhost/api/reading/documents', { method: 'POST', body: JSON.stringify(body), headers });
beforeEach(() => {
  vi.clearAllMocks(); mocks.loggedIn = true;
  mocks.register.mockResolvedValue({ status: 'ready', document: { id: input.id } });
  mocks.version.mockResolvedValue({ id: 'content-version' });
});
describe('explicit sync registration', () => {
  it('requires an account before creating cloud metadata', async () => {
    mocks.loggedIn = false;
    expect((await POST(request(input))).status).toBe(401);
    expect(mocks.register).not.toHaveBeenCalled();
  });
  it('rejects parsed content in progress mode before any cloud write', async () => {
    expect((await POST(request({ ...input, snapshot: { content: 'must stay local' } }))).status).toBe(400);
    expect(mocks.register).not.toHaveBeenCalled();
    expect(mocks.saveSnapshot).not.toHaveBeenCalled();
  });
  it('rejects an explicitly unsupported reading protocol before parsing or writing', async () => {
    const response = await POST(request(input, { 'X-Reading-Protocol': '99' }));
    expect(response.status).toBe(426);
    expect(await response.json()).toEqual({ code: 'unsupported_protocol', supported: '1' });
    expect(mocks.register).not.toHaveBeenCalled(); expect(mocks.saveSnapshot).not.toHaveBeenCalled();
  });
  it('registers progress metadata without saving a body snapshot', async () => {
    const response = await POST(request(input));
    expect(await response.json()).toEqual({ document: { id: input.id, contentVersionId: 'content-version' } });
    expect(mocks.register).toHaveBeenCalledWith('user:a', input);
    expect(mocks.saveSnapshot).not.toHaveBeenCalled();
    expect(mocks.validateSnapshot).not.toHaveBeenCalled();
  });
  it('preserves both local and cloud state when association requires confirmation', async () => {
    mocks.register.mockResolvedValue({ status: 'association_required' });
    const response = await POST(request(input));
    expect(response.status).toBe(409);
    expect(mocks.saveSnapshot).not.toHaveBeenCalled();
    expect(mocks.version).not.toHaveBeenCalled();
  });
});
