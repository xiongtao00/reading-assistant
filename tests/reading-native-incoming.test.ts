import { describe, expect, it, vi } from 'vitest';
import { createNativeIncoming } from '../libs/reading/native-incoming';

describe('native cold-start input', () => {
  it('delivers input received before the first workspace subscribes', async () => {
    const input = createNativeIncoming<string>();
    input.capture()('https://example.com');
    const listener = vi.fn();
    input.subscribe(listener);
    expect(listener).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(listener).toHaveBeenCalledExactlyOnceWith('https://example.com');
  });

  it('drops an in-flight file read when the recipient account changes', () => {
    const input = createNativeIncoming<string>();
    const deliver = input.capture();
    const stop = input.subscribe(vi.fn());
    stop();
    const otherAccount = vi.fn();
    input.subscribe(otherAccount);
    deliver('private file');
    expect(otherAccount).not.toHaveBeenCalled();
  });

  it('does not replay queued input to a replacement workspace', async () => {
    const input = createNativeIncoming<string>();
    input.capture()('private file');
    input.subscribe(vi.fn())();
    const otherAccount = vi.fn();
    input.subscribe(otherAccount);
    await Promise.resolve();
    expect(otherAccount).not.toHaveBeenCalled();
  });

  it('ignores events received between account workspaces', () => {
    const input = createNativeIncoming<string>();
    input.subscribe(vi.fn())();
    input.capture()('private file');
    const next = vi.fn();
    input.subscribe(next);
    expect(next).not.toHaveBeenCalled();
  });
});
