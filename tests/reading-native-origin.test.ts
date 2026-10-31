import { describe, expect, it } from 'vitest';
import { isReadingNativeOrigin, readingNativeCors } from '@libs/reading/native-origin';

describe('native reading origins', () => {
  const configured = 'capacitor://localhost,tauri://localhost';
  it('requires an explicit exact origin and rejects wildcards and opaque origins', () => {
    expect(isReadingNativeOrigin('capacitor://localhost', configured)).toBe(true);
    expect(isReadingNativeOrigin('capacitor://evil', configured)).toBe(false);
    expect(isReadingNativeOrigin('null', 'null')).toBe(false);
    expect(isReadingNativeOrigin('*', '*')).toBe(false);
  });
  it('allows only the reading request methods and headers without cookies', () => {
    const request = new Request('https://api.example/api/reading/books', { method: 'OPTIONS', headers: { Origin: 'capacitor://localhost', 'Access-Control-Request-Method': 'PUT', 'Access-Control-Request-Headers': 'authorization, content-type, x-reading-protocol' } });
    const cors = readingNativeCors(request, configured);
    expect(cors.allowed).toBe(true);
    expect(cors.headers.get('Access-Control-Allow-Origin')).toBe('capacitor://localhost');
    expect(cors.headers.has('Access-Control-Allow-Credentials')).toBe(false);
    request.headers.set('Access-Control-Request-Headers', 'x-arbitrary');
    expect(readingNativeCors(request, configured).allowed).toBe(false);
    request.headers.delete('Access-Control-Request-Headers');
    request.headers.set('Access-Control-Request-Method', 'PATCH');
    expect(readingNativeCors(request, configured).allowed).toBe(false);
  });
});
