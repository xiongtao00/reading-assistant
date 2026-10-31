import type { ReadingState } from './session';

export type ReadingSyncOperation = {
  id: string;
  documentId: string;
  baseRevision: number;
  state: ReadingState;
  createdAt: string;
  attempts: number;
  deleted?: boolean;
};

export type SyncResult =
  | { status: 'applied'; revision: number }
  | { status: 'conflict'; revision: number }
  | { status: 'retry'; error: unknown };

export type SyncTransport = (operation: ReadingSyncOperation) => Promise<SyncResult>;

/** In-memory queue shared by browser and native storage adapters. */
export class ReadingSyncQueue {
  private readonly pending = new Map<string, ReadingSyncOperation>();
  private running = false;

  enqueue(operation: Omit<ReadingSyncOperation, 'attempts'>) {
    const current = this.pending.get(operation.documentId);
    this.pending.set(operation.documentId, {
      ...operation,
      attempts: current?.attempts || 0,
    });
  }

  get size() {
    return this.pending.size;
  }

  snapshot() {
    return [...this.pending.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  clear(documentId: string) {
    this.pending.delete(documentId);
  }

  async flush(transport: SyncTransport) {
    if (this.running) return;
    this.running = true;
    try {
      for (const operation of this.snapshot()) {
        const current = this.pending.get(operation.documentId);
        if (!current || current.id !== operation.id) continue;
        try {
          const result = await transport({ ...current, attempts: current.attempts + 1 });
          const latest = this.pending.get(current.documentId);
          // The transport may finish after an edit, account cleanup or sync stop.
          // Only acknowledge the operation it actually sent.
          if (latest !== current) {
            if (latest && result.status === 'applied' && latest.baseRevision === current.baseRevision) {
              this.pending.set(current.documentId, { ...latest, baseRevision: result.revision });
            }
            continue;
          }
          if (result.status === 'applied') this.pending.delete(current.documentId);
          else if (result.status === 'conflict') {
            this.pending.set(current.documentId, { ...current, attempts: current.attempts + 1 });
          } else {
            this.pending.set(current.documentId, { ...current, attempts: current.attempts + 1 });
          }
        } catch (error) {
          if (this.pending.get(current.documentId) === current) {
            this.pending.set(current.documentId, { ...current, attempts: current.attempts + 1 });
          }
          return;
        }
      }
    } finally {
      this.running = false;
    }
  }
}
