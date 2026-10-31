import { describe, expect, it } from 'vitest';
import { readerShortcut } from '../libs/reading-ui/reader-shortcuts';
const key = (value: string, patch: Partial<KeyboardEvent> = {}) => ({ key: value, metaKey: true, ctrlKey: false, altKey: false, shiftKey: false, isComposing: false, keyCode: 0, ...patch });
describe('reader keyboard shortcuts', () => {
  it('maps document and reader zoom commands', () => {
    expect(readerShortcut(key('o'), false)).toBe('open');
    expect(readerShortcut(key('O', { shiftKey: true }), false)).toBe('openWeb');
    expect(readerShortcut(key('='), false)).toBe('zoomIn');
    expect(readerShortcut(key('-'), false)).toBe('zoomOut');
    expect(readerShortcut(key('0'), false)).toBe('zoomReset');
  });
  it('leaves input methods and editing shortcuts to the system', () => {
    expect(readerShortcut(key('o'), true)).toBeNull();
    expect(readerShortcut(key('o', { isComposing: true }), false)).toBeNull();
    expect(readerShortcut(key('o', { keyCode: 229 }), false)).toBeNull();
    expect(readerShortcut(key('o', { altKey: true }), false)).toBeNull();
    expect(readerShortcut(key('o', { metaKey: false }), false)).toBeNull();
  });
});
