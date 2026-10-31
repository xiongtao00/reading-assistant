export type ReaderShortcut = 'open' | 'openWeb' | 'zoomIn' | 'zoomOut' | 'zoomReset';

export function readerShortcut(event: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'isComposing' | 'keyCode'>, editing: boolean): ReaderShortcut | null {
  if (event.isComposing || event.keyCode === 229 || editing || event.altKey || !(event.metaKey || event.ctrlKey)) return null;
  if (event.key.toLowerCase() === 'o') return event.shiftKey ? 'openWeb' : 'open';
  if (event.key === '+' || event.key === '=') return 'zoomIn';
  if (event.key === '-') return 'zoomOut';
  if (event.key === '0') return 'zoomReset';
  return null;
}
