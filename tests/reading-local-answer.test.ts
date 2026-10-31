import { afterEach, describe, expect, it, vi } from 'vitest';
const getDocument = vi.hoisted(() => vi.fn());
vi.mock('../libs/reading/documents', () => ({ getReadingDocument: getDocument }));
import { answerReadingSelection } from '../libs/reading/answer.server';

afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });
describe('AI answers for device-only documents', () => {
  it('sends only the explicitly selected passage and question without a cloud document lookup', async () => {
    vi.stubEnv('LLM_API_KEY', 'test-key');
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ choices: [{ message: { content: 'A concise answer.' } }] }));
    expect(await answerReadingSelection('user:a', 'What is the claim?', 'Only this selected passage.', undefined, fetcher)).toBe('A concise answer.');
    const payload = JSON.parse(fetcher.mock.calls[0][1]!.body as string);
    expect(JSON.parse(payload.messages[1].content)).toEqual({ question: 'What is the claim?', selectedText: 'Only this selected passage.' });
    expect(getDocument).not.toHaveBeenCalled();
  });
  it('rejects invalid selections before contacting a provider', async () => {
    const fetcher = vi.fn<typeof fetch>();
    await expect(answerReadingSelection('user:a', ' ', 'passage', undefined, fetcher)).rejects.toMatchObject({ code: 'invalid_question' });
    await expect(answerReadingSelection('user:a', 'question', 'a'.repeat(20001), undefined, fetcher)).rejects.toMatchObject({ code: 'invalid_question' });
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('releases the owner request slot after provider failure so retry can succeed', async () => {
    vi.stubEnv('LLM_API_KEY', 'test-key');
    const fetcher = vi.fn<typeof fetch>().mockRejectedValueOnce(new Error('network offline')).mockResolvedValueOnce(Response.json({ choices: [{ message: { content: 'Recovered answer.' } }] }));
    await expect(answerReadingSelection('user:a', 'question', 'passage', undefined, fetcher)).rejects.toMatchObject({ code: 'answer_failed' });
    expect(await answerReadingSelection('user:a', 'question', 'passage', undefined, fetcher)).toBe('Recovered answer.');
  });
});
