import { describe, expect, it, vi } from 'vitest';
import { emptyReadingState } from '../libs/reading/session';
import { ReadingSyncQueue } from '../libs/reading/sync';

const operation = (documentId: string, id: string) => ({
  id, documentId, baseRevision: 0, state: emptyReadingState(), createdAt: id,
});

describe('ReadingSyncQueue', () => {
  it('coalesces pending changes for one document and removes applied work', async () => {
    const queue = new ReadingSyncQueue();
    queue.enqueue(operation('doc', 'first'));
    queue.enqueue(operation('doc', 'second'));
    expect(queue.size).toBe(1);
    const transport = vi.fn(async () => ({ status: 'applied' as const, revision: 1 }));
    await queue.flush(transport);
    expect(transport).toHaveBeenCalledWith(expect.objectContaining({ id: 'second', attempts: 1 }));
    expect(queue.size).toBe(0);
  });

  it('retains conflicts and increments attempts for a later retry', async () => {
    const queue = new ReadingSyncQueue();
    queue.enqueue(operation('doc', 'operation'));
    const transport = vi.fn()
      .mockResolvedValueOnce({ status: 'conflict' as const, revision: 2 })
      .mockResolvedValueOnce({ status: 'applied' as const, revision: 3 });
    await queue.flush(transport);
    expect(queue.snapshot()[0]).toMatchObject({ attempts: 1, id: 'operation' });
    await queue.flush(transport);
    expect(transport).toHaveBeenLastCalledWith(expect.objectContaining({ attempts: 2 }));
    expect(queue.size).toBe(0);
  });

  it('keeps work after a transport failure', async () => {
    const queue = new ReadingSyncQueue();
    queue.enqueue(operation('doc', 'operation'));
    await queue.flush(vi.fn().mockRejectedValue(new Error('offline')));
    expect(queue.snapshot()[0]).toMatchObject({ attempts: 1 });
  });
});
