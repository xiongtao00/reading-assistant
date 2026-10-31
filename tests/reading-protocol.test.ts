import { describe, expect, it } from 'vitest';
import { readingCapabilities, readingProtocolStatus } from '../libs/reading/protocol';
describe('reading protocol compatibility', () => {
  it('keeps omitted headers legacy-compatible and rejects unknown explicit versions', () => {
    expect(readingProtocolStatus(null)).toBe('legacy'); expect(readingProtocolStatus('')).toBe('legacy');
    expect(readingProtocolStatus('1')).toBe('supported'); expect(readingProtocolStatus('2')).toBe('unsupported');
    expect(readingCapabilities.features).toContain('contentVersions');
  });
});
