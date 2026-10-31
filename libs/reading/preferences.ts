import { readingConfig, readingSyncModes, type ReadingSyncMode } from '../../config/reading';
export type { ReadingSyncMode } from '../../config/reading';

const key = (accountId: string) => `reading-preferences-v1:${accountId}`;
export function readDefaultReadingSyncMode(accountId: string): ReadingSyncMode {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key(accountId)) || '{}');
    const mode = value && typeof value === 'object' && 'defaultSyncMode' in value ? value.defaultSyncMode : null;
    return readingSyncModes.includes(mode as ReadingSyncMode) ? mode as ReadingSyncMode : readingConfig.defaultSyncMode;
  } catch { return readingConfig.defaultSyncMode; }
}

export function saveDefaultReadingSyncMode(accountId: string, mode: ReadingSyncMode) {
  if (!accountId || !readingSyncModes.includes(mode)) throw new Error('invalid_sync_preference');
  localStorage.setItem(key(accountId), JSON.stringify({ defaultSyncMode: mode }));
}
