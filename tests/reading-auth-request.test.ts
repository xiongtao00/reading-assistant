import { describe, expect, it } from 'vitest';
import { isReadingAuthRequest } from '@libs/reading/auth-request';

describe('native credential request boundary', () => {
  const base = 'https://reader.example/app';
  it('allows only reading API paths on the trusted origin', () => {
    expect(isReadingAuthRequest('/api/reading/books', base)).toBe(true);
    expect(isReadingAuthRequest('https://reader.example/api/reading/books', base)).toBe(true);
    expect(isReadingAuthRequest('/api/payment/initiate', base)).toBe(false);
    expect(isReadingAuthRequest('/article?url=/api/reading/books', base)).toBe(false);
  });
  it('rejects external origins, credentials and protocol changes', () => {
    expect(isReadingAuthRequest('https://evil.example/api/reading/books', base)).toBe(false);
    expect(isReadingAuthRequest('//evil.example/api/reading/books', base)).toBe(false);
    expect(isReadingAuthRequest('http://reader.example/api/reading/books', base)).toBe(false);
    expect(isReadingAuthRequest('https://user:password@reader.example/api/reading/books', base)).toBe(false);
  });
});
