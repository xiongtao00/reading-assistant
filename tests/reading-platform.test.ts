import { describe, expect, it, vi } from 'vitest';
import { browserReadingPlatform, setReadingPlatform, subscribeReadingPlatform } from '@libs/reading/platform';

describe('reading platform subscription', () => {
  it('delivers initial and asynchronously installed adapters and stops on cleanup', () => {
    setReadingPlatform(browserReadingPlatform);
    const listener = vi.fn();
    const stop = subscribeReadingPlatform(listener);
    expect(listener).toHaveBeenLastCalledWith(browserReadingPlatform);
    const native = { openFile: vi.fn().mockResolvedValue(null) };
    setReadingPlatform(native);
    expect(listener).toHaveBeenLastCalledWith(native);
    expect(listener).toHaveBeenCalledTimes(2);
    stop();
    setReadingPlatform(browserReadingPlatform);
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
