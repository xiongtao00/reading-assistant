import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ session: vi.fn(), issue: vi.fn() }));
vi.mock('@libs/auth', () => ({ auth: { api: { getSession: mocks.session } } }));
vi.mock('@libs/auth/mobile-code', () => ({ issueMobileCode: mocks.issue }));
vi.mock('@libs/auth/mobile-code-store', () => ({ mobileCodeStore: {} }));
vi.mock('@libs/i18n', () => ({ defaultLocale: 'en' }));
import { GET } from '../apps/next-app/app/api/mobile/auth/start/route';

const query = () => new URLSearchParams({ state: 's'.repeat(32), code_challenge: 'c'.repeat(43), returnUrl: 'readingassistant://auth/callback' });
beforeEach(() => { vi.clearAllMocks(); mocks.session.mockResolvedValue(null); mocks.issue.mockResolvedValue('one-time-code'); });
describe('mobile browser login entry', () => {
  it('redirects guests to login and retains the full authorization return path', async () => {
    const path = `/api/mobile/auth/start?${query()}`;
    const response = await GET(new Request(`https://reader.example${path}`));
    const login = new URL(response.headers.get('Location')!);
    expect(login.pathname).toBe('/en/signin');
    expect(login.searchParams.get('returnTo')).toBe(path);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(mocks.issue).not.toHaveBeenCalled();
  });
  it('rejects arbitrary callbacks before querying the account or issuing a code', async () => {
    const params = query(); params.set('returnUrl', 'https://evil.example');
    expect((await GET(new Request(`https://reader.example/api/mobile/auth/start?${params}`))).status).toBe(400);
    expect(mocks.session).not.toHaveBeenCalled();
    expect(mocks.issue).not.toHaveBeenCalled();
  });
  it('issues only a code after the browser has authenticated', async () => {
    mocks.session.mockResolvedValue({ user: { id: 'u1' }, session: { id: 's1' } });
    const response = await GET(new Request(`https://reader.example/api/mobile/auth/start?${query()}`));
    const callback = new URL(response.headers.get('Location')!);
    expect(callback.searchParams.get('code')).toBe('one-time-code');
    expect(callback.searchParams.has('credential')).toBe(false);
    expect(mocks.issue).toHaveBeenCalledWith({}, 'u1', 's1', 'c'.repeat(43));
  });
});
