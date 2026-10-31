/** Platform capabilities consumed by the shared reader shell.
 * Native hosts implement these adapters; the web host can provide browser fallbacks.
 */
export type ReadingFileSource = {
  name: string;
  type: string;
  size: number;
  bytes: Blob;
};

export interface ReadingPlatform {
  openFile(): Promise<ReadingFileSource | null>;
  shareFile?(file: ReadingFileSource): Promise<void>;
  openExternalLogin?(returnUrl: string): Promise<void>;
  cancelLogin?(): Promise<void>;
  configureMenu?(labels: { app: string; file: string; edit: string; view: string; window: string; open: string; openWeb: string; zoomIn: string; zoomOut: string; zoomReset: string }): Promise<void>;
  onCommand?(listener: (command: 'open' | 'openWeb' | 'zoomIn' | 'zoomOut' | 'zoomReset') => void): () => void;
  /** Subscribe to a validated native auth callback. Returns an unsubscribe function. */
  onAuthCallback?(listener: (credential: string) => void): () => void;
  /** Subscribe to an incoming shared HTTP(S) URL from the native share sheet. */
  onSharedLink?(listener: (url: string) => void): () => void;
  /** Subscribe to a local file handed off by a native share extension. */
  onSharedFile?(listener: (file: ReadingFileSource) => void): () => void;
  saveCredential?(key: string, value: string): Promise<void>;
  loadCredential?(key: string): Promise<string | null>;
  removeCredential?(key: string): Promise<void>;
}

let activePlatform: ReadingPlatform;
const platformListeners = new Set<(platform: ReadingPlatform) => void>();
export function setReadingPlatform(platform: ReadingPlatform) {
  activePlatform = platform;
  for (const listener of platformListeners) listener(platform);
}
export function subscribeReadingPlatform(listener: (platform: ReadingPlatform) => void) {
  platformListeners.add(listener);
  listener(getReadingPlatform());
  return () => { platformListeners.delete(listener); };
}
export function getReadingPlatform(): ReadingPlatform { return activePlatform || browserReadingPlatform; }

export const browserReadingPlatform: ReadingPlatform = {
  async openFile() {
    if (typeof document === 'undefined') return null;
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.onchange = () => {
        const file = input.files?.[0];
        resolve(file ? { name: file.name, type: file.type, size: file.size, bytes: file } : null);
      };
      input.click();
    });
  },
};
