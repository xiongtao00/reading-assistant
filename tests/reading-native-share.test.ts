import { describe, expect, it, vi } from 'vitest';
import { shareNativeReadingFile } from '@libs/reading/native-share';

describe('native file sharing', () => {
  const file = { name: '../book.pdf', type: 'application/pdf', size: 4, bytes: new Blob([new Uint8Array([0, 128, 255, 10])]) };
  it('writes original bytes to cache and retains them until sharing finishes', async () => {
    const storage = { write: vi.fn().mockResolvedValue('file:///cache/book.pdf'), remove: vi.fn().mockResolvedValue(undefined) };
    await shareNativeReadingFile(file, storage, async uri => {
      expect(uri).toBe('file:///cache/book.pdf');
      expect(storage.remove).not.toHaveBeenCalled();
    });
    const [path, data] = storage.write.mock.calls[0];
    expect(path).toMatch(/^reading-share\/[a-f0-9-]+\/book.pdf$/);
    expect(Buffer.from(data, 'base64')).toEqual(Buffer.from([0, 128, 255, 10]));
    expect(storage.remove).toHaveBeenCalledWith(path);
  });
  it('cleans up on cancellation and preserves the original share error', async () => {
    const storage = { write: vi.fn().mockResolvedValue('file:///cache/book.pdf'), remove: vi.fn().mockRejectedValue(new Error('cleanup')) };
    await expect(shareNativeReadingFile(file, storage, async () => { throw new Error('cancelled'); })).rejects.toThrow('cancelled');
    expect(storage.remove).toHaveBeenCalledOnce();
  });
});
