import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readDefaultReadingSyncMode, saveDefaultReadingSyncMode } from '../libs/reading/preferences';
const values = new Map<string, string>();
beforeEach(() => { values.clear(); vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value) }); });
afterEach(() => vi.unstubAllGlobals());
describe('account default sync preference', () => {
  it('defaults to local and separates accounts', () => {
    expect(readDefaultReadingSyncMode('a')).toBe('local');
    saveDefaultReadingSyncMode('a', 'full');
    expect(readDefaultReadingSyncMode('a')).toBe('full');
    expect(readDefaultReadingSyncMode('b')).toBe('local');
  });
  it('fails closed to local for invalid or unavailable storage', () => {
    values.set('reading-preferences-v1:a', '{invalid');
    expect(readDefaultReadingSyncMode('a')).toBe('local');
    values.set('reading-preferences-v1:a', JSON.stringify({ defaultSyncMode: 'unknown' }));
    expect(readDefaultReadingSyncMode('a')).toBe('local');
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('unavailable'); } });
    expect(readDefaultReadingSyncMode('a')).toBe('local');
  });
});
