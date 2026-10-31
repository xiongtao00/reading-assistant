import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({
  native: true, addListener: vi.fn(), launch: vi.fn(),
  secure: { save: vi.fn(), load: vi.fn(), remove: vi.fn(), readSharedFile: vi.fn(), pendingSharedInputs: vi.fn(), ackSharedInput: vi.fn() },
}));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => mocks.native }, registerPlugin: () => mocks.secure }));
vi.mock('@capacitor/app', () => ({ App: { addListener: mocks.addListener, getLaunchUrl: mocks.launch } }));
vi.mock('@capacitor/browser', () => ({ Browser: { open: vi.fn() } }));
vi.mock('@capacitor/share', () => ({ Share: { share: vi.fn() } }));
vi.mock('@capacitor/filesystem', () => ({ Directory: { Cache: 'cache' }, Filesystem: {} }));
vi.mock('@capawesome/capacitor-file-picker', () => ({ FilePicker: {} }));
import { createCapacitorPlatform } from '../apps/reader-client/src/capacitor-platform';

beforeEach(() => {
  vi.clearAllMocks(); mocks.native = true;
  vi.stubGlobal('window', { addEventListener: vi.fn() });
  vi.stubGlobal('CustomEvent', class { detail: unknown; constructor(_type: string, options: { detail: unknown }) { this.detail = options.detail; } });
  mocks.launch.mockResolvedValue(undefined);
  mocks.secure.pendingSharedInputs.mockResolvedValue({ items: [] });
  mocks.secure.readSharedFile.mockResolvedValue({ data: btoa('A shared original') });
});

describe('Capacitor incoming share lifecycle', () => {
  it('buffers a cold-start shared link until the workspace subscribes', async () => {
    mocks.launch.mockResolvedValue({ url: 'readingassistant://share/?url=https%3A%2F%2Fexample.com%2Farticle' });
    const platform = (await createCapacitorPlatform())!;
    const link = vi.fn(); platform.onSharedLink!(link);
    await vi.waitFor(() => expect(link).toHaveBeenCalledWith('https://example.com/article'));
  });

  it('reads a durable inbox only after the workspace subscribes and acknowledges delivery', async () => {
    const url = new URL('readingassistant://share/');
    url.searchParams.set('file', 'file:///private/group/Incoming/book.txt'); url.searchParams.set('name', 'book.txt');
    mocks.secure.pendingSharedInputs.mockResolvedValue({ items: [{ id: 'share-id', url: url.href }] });
    const platform = (await createCapacitorPlatform())!;
    expect(mocks.secure.pendingSharedInputs).not.toHaveBeenCalled();
    platform.onSharedLink!(vi.fn());
    const file = vi.fn(); platform.onSharedFile!(file);
    await vi.waitFor(() => expect(mocks.secure.ackSharedInput).toHaveBeenCalledWith({ id: 'share-id' }));
    expect(await file.mock.calls[0][0].bytes.text()).toBe('A shared original');
  });

  it('keeps an unread file pending when native reading fails', async () => {
    const url = 'readingassistant://share/?file=file%3A%2F%2F%2Fprivate%2Fgroup%2FIncoming%2Fbook.txt&name=book.txt';
    mocks.secure.pendingSharedInputs.mockResolvedValue({ items: [{ id: 'share-id', url }] });
    mocks.secure.readSharedFile.mockRejectedValue(new Error('device_locked'));
    const platform = (await createCapacitorPlatform())!;
    platform.onSharedLink!(vi.fn()); platform.onSharedFile!(vi.fn());
    await vi.waitFor(() => expect(mocks.secure.readSharedFile).toHaveBeenCalled());
    expect(mocks.secure.ackSharedInput).not.toHaveBeenCalled();
  });
});
