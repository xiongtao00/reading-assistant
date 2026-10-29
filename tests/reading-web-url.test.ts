import { expect, it } from 'vitest';
import { completeWebUrl } from '../libs/reading/web-url';
import { normalizeWebUrl } from '../libs/reading/web-network.server';
it('completes user addresses without changing explicit protocols or resource paths', () => {
  expect(completeWebUrl(' example.com/path?q=hello#section ')).toBe('https://example.com/path?q=hello#section');
  expect(completeWebUrl('http://example.com/path')).toBe('http://example.com/path');
  expect(completeWebUrl('https://example.com/path')).toBe('https://example.com/path');
  expect(completeWebUrl('//example.com/path')).toBe('https://example.com/path');
  expect(completeWebUrl(' ')).toBe('');
  for (const value of ['javascript:alert(1)', 'file:///etc/passwd', '127.0.0.1/path', 'localhost/path', 'not a URL']) expect(() => normalizeWebUrl(completeWebUrl(value))).toThrow();
});
