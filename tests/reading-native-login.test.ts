import { describe, expect, it, vi } from 'vitest';
import { createNativeReadingLogin } from '../libs/reading/native-login';

const code = 'a'.repeat(43);
const callback = (state = 'state') => `readingassistant://auth/callback?state=${state}&code=${code}`;
function setup() {
  const open = vi.fn().mockResolvedValue(undefined);
  const save = vi.fn().mockResolvedValue(undefined);
  const request = vi.fn().mockResolvedValue(new Response(JSON.stringify({ credential: 'native-credential' })));
  const login = createNativeReadingLogin({ open, save, fetch: request });
  return { open, save, request, login };
}

describe('shared native PKCE login', () => {
  it('saves access and refresh credentials together in the secure slot before notifying the host', async () => {
    const { login, request, save } = setup();
    const listener = vi.fn(); login.onAuthCallback(listener);
    const bundle = { version: 1, credential: 'access', refreshCredential: 'a'.repeat(43), accountId: 'account-a' };
    request.mockResolvedValue(Response.json(bundle));
    await login.openExternalLogin('https://reader.example/api/mobile/auth/start?state=state');
    expect(await login.receive(callback())).toBe(true);
    expect(JSON.parse(save.mock.calls[0][0])).toEqual(bundle);
    expect(listener).toHaveBeenCalledWith(JSON.stringify(bundle));
  });
  it('exchanges one callback and saves the credential before notifying', async () => {
    const { login, open, save, request } = setup();
    const listener = vi.fn();
    login.onAuthCallback(listener);
    await login.openExternalLogin('https://reader.example/api/mobile/auth/start?state=state');
    const url = new URL(open.mock.calls[0][0]);
    expect(url.searchParams.get('returnUrl')).toBe('readingassistant://auth/callback');
    expect(url.searchParams.get('code_challenge')).toMatch(/^[\w-]{43}$/);
    expect(await login.receive(callback('wrong'))).toBe(false);
    expect(request).not.toHaveBeenCalled();
    expect(await login.receive(callback())).toBe(true);
    const [endpoint, options] = request.mock.calls[0];
    expect(endpoint).toBe('https://reader.example/api/mobile/auth/exchange');
    expect(options.credentials).toBe('omit');
    expect(options.redirect).toBe('error');
    const body = JSON.parse(options.body);
    expect(body.code).toBe(code);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body.verifier)));
    expect(Buffer.from(digest).toString('base64url')).toBe(url.searchParams.get('code_challenge'));
    expect(save).toHaveBeenCalledWith('native-credential');
    expect(listener).toHaveBeenCalledWith('native-credential');
    expect(await login.receive(callback())).toBe(false);
    expect(request).toHaveBeenCalledOnce();
  });

  it('does not open untrusted login URLs', async () => {
    const { login, open } = setup();
    for (const url of ['http://reader.example/api/mobile/auth/start?state=s', 'https://reader.example/other?state=s', 'https://user@reader.example/api/mobile/auth/start?state=s']) {
      await expect(login.openExternalLogin(url)).rejects.toThrow('invalid_login_callback');
    }
    expect(open).not.toHaveBeenCalled();
  });

  it('does not save a response superseded by a newer login attempt', async () => {
    const { login, request, save } = setup();
    let resolve!: (response: Response) => void;
    request.mockImplementation(() => new Promise<Response>(done => { resolve = done; }));
    await login.openExternalLogin('https://reader.example/api/mobile/auth/start?state=state');
    const receiving = login.receive(callback());
    await login.openExternalLogin('https://reader.example/api/mobile/auth/start?state=new-state');
    resolve(new Response(JSON.stringify({ credential: 'old' })));
    expect(await receiving).toBe(false);
    expect(save).not.toHaveBeenCalled();
  });

  it('keeps the account signed out on exchange or secure-storage failure', async () => {
    const { login, save } = setup();
    const listener = vi.fn(); login.onAuthCallback(listener);
    save.mockRejectedValue(new Error('keychain_locked'));
    await login.openExternalLogin('https://reader.example/api/mobile/auth/start?state=state');
    await expect(login.receive(callback())).rejects.toThrow('keychain_locked');
    expect(listener).not.toHaveBeenCalled();
  });

  it('cancels pending login when the user signs out', async () => {
    const { login, request, save } = setup();
    await login.openExternalLogin('https://reader.example/api/mobile/auth/start?state=state');
    await login.cancelLogin();
    expect(await login.receive(callback())).toBe(false);
    expect(request).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });
});
