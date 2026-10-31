import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ native: true, open: vi.fn(), stat: vi.fn(), read: vi.fn(), drop: vi.fn() }));
vi.mock('@tauri-apps/api/webview', () => ({ getCurrentWebview: () => ({ onDragDropEvent: mocks.drop }) }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => mocks.native }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: mocks.open }));
vi.mock('@tauri-apps/plugin-fs', () => ({ stat: mocks.stat, readFile: mocks.read }));
import { createTauriPlatform } from '../apps/reader-client/src/tauri-platform';

beforeEach(() => {
  vi.clearAllMocks(); mocks.native = true;
  mocks.drop.mockResolvedValue(() => {});
  mocks.open.mockResolvedValue('/Users/reader/Documents/book.txt');
  mocks.stat.mockResolvedValue({ isFile: true, size: 3 });
  mocks.read.mockResolvedValue(new Uint8Array([65, 66, 67]));
});
describe('Tauri selected file adapter', () => {
  it('delivers dropped files through the workspace subscription and stops after cleanup', async () => {
    const platform = (await createTauriPlatform())!;
    const listener = vi.fn();
    const stop = platform.onSharedFile!(listener);
    const handler = mocks.drop.mock.calls[0][0];
    handler({ payload: { type: 'drop', paths: ['/tmp/book.txt'] } });
    await vi.waitFor(() => expect(listener).toHaveBeenCalledOnce());
    expect(listener.mock.calls[0][0].name).toBe('book.txt');
    stop();
    handler({ payload: { type: 'drop', paths: ['/tmp/other.txt'] } });
    await Promise.resolve();
    expect(listener).toHaveBeenCalledOnce();
  });
  it('does not enable native capabilities in browsers', async () => {
    mocks.native = false;
    expect(await createTauriPlatform()).toBeNull();
  });
  it('reads bytes from a user-selected supported file', async () => {
    const platform = await createTauriPlatform();
    const file = await platform!.openFile();
    expect(file?.name).toBe('book.txt');
    expect(await file?.bytes.text()).toBe('ABC');
    expect(mocks.read).toHaveBeenCalledWith('/Users/reader/Documents/book.txt');
  });
  it('treats dialog cancellation as no import', async () => {
    mocks.open.mockResolvedValue(null);
    expect(await (await createTauriPlatform())!.openFile()).toBeNull();
    expect(mocks.read).not.toHaveBeenCalled();
  });
  it('rejects unsupported names and oversized files before reading', async () => {
    const platform = (await createTauriPlatform())!;
    mocks.open.mockResolvedValue('/tmp/script.js');
    await expect(platform.openFile()).rejects.toThrow('unsupported_format');
    mocks.open.mockResolvedValue('/tmp/book.pdf');
    mocks.stat.mockResolvedValue({ isFile: true, size: 51 * 1024 * 1024 });
    await expect(platform.openFile()).rejects.toThrow('invalid_file');
    expect(mocks.read).not.toHaveBeenCalled();
  });
});
