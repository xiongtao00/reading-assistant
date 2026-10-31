import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readCachedWorkspace, writeCachedWorkspace } from '../libs/reading/file-cache';
const storage = () => {
  const map = new Map<string, string>();
  return { getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => map.set(key, value), removeItem: (key: string) => map.delete(key) };
};
beforeEach(() => { vi.stubGlobal('sessionStorage', storage()); vi.stubGlobal('localStorage', storage()); });
afterEach(() => vi.unstubAllGlobals());
describe('durable account workspace index', () => {
  it('survives a new browser session and separates account and guest indices', () => {
    writeCachedWorkspace({ ids: ['file-a'], activeId: 'file-a' }, 'user:a');
    writeCachedWorkspace({ ids: ['guest-file'], activeId: 'guest-file' }, 'guest');
    vi.stubGlobal('sessionStorage', storage());
    expect(readCachedWorkspace('user:a')).toEqual({ ids: ['file-a'], activeId: 'file-a' });
    expect(readCachedWorkspace('user:b')).toEqual({ ids: [], activeId: null });
    expect(readCachedWorkspace('guest')).toEqual({ ids: ['guest-file'], activeId: 'guest-file' });
  });
});
