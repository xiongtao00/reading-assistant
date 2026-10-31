import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ loggedIn: true, selection: vi.fn(), saved: vi.fn() }));
vi.mock('@/components/reading/server-owner', () => ({
  allowReadingWrite: () => true,
  requireReadingAccount: async () => mocks.loggedIn ? null : Response.json({ code: 'login_required' }, { status: 401 }),
  readingOwner: async () => ({ id: 'user:a', scope: 'account' }),
  readingJson: (value: unknown, status = 200) => Response.json(value, { status }),
}));
vi.mock('@libs/reading/answer.server', () => ({
  answerReadingSelection: mocks.selection, answerReadingQuestion: mocks.saved,
  ReadingAnswerError: class extends Error {},
}));
import { POST } from '../apps/next-app/app/api/reading/answer/route';
beforeEach(() => { vi.clearAllMocks(); mocks.loggedIn = true; mocks.selection.mockResolvedValue('answer'); });
const request = (body: unknown) => new Request('http://localhost/api/reading/answer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

describe('local question API', () => {
  it('requires login before accepting local question content', async () => {
    mocks.loggedIn = false;
    expect((await POST(request({ question: 'why?', sourceText: 'passage' }))).status).toBe(401);
    expect(mocks.selection).not.toHaveBeenCalled();
  });
  it('answers a local selection without loading a saved card', async () => {
    const response = await POST(request({ question: 'why?', sourceText: 'passage' }));
    expect(await response.json()).toEqual({ answer: 'answer' });
    expect(mocks.selection).toHaveBeenCalledWith('user:a', 'why?', 'passage', expect.any(AbortSignal));
    expect(mocks.saved).not.toHaveBeenCalled();
  });
  it('rejects mixed protocols and oversized bodies even without a content-length header', async () => {
    expect((await POST(request({ question: 'why?', sourceText: 'passage', documentId: 'a'.repeat(64), cardId: crypto.randomUUID() }))).status).toBe(400);
    expect((await POST(request({ question: 'why?', sourceText: 'a'.repeat(160000) }))).status).toBe(400);
    expect(mocks.selection).not.toHaveBeenCalled();
    expect(mocks.saved).not.toHaveBeenCalled();
  });
});
