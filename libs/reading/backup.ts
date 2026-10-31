import { z } from 'zod';
import { readingConfig, readingStateSchema, type ReadingDocument, type ReadingState } from './session';
import { resolvesReference, type ReadingImportSnapshot } from './import-model';

const backupSchema = z.object({
  version: z.literal(1), ownerId: z.string().min(1).max(1024), exportedAt: z.string().datetime(),
  document: z.object({
    title: z.string().max(1024), fingerprint: z.string().regex(/^[0-9a-f]{64}$/),
    format: z.enum(['pdf', 'txt', 'markdown', 'epub', 'docx', 'web']),
    import: z.object({ snapshotId: z.string().regex(/^[0-9a-f]{64}$/), modelVersion: z.literal(1), parser: z.object({ id: z.string().max(100), version: z.string().max(100) }).strict() }).strict().optional(),
    state: readingStateSchema,
  }).strict(),
}).strict();
export const readingBackupMaxBytes = readingConfig.maxStateBytes + 16384;

export function exportReadingBackup(document: ReadingDocument, ownerId: string): string {
  const value = backupSchema.parse({ version: 1, ownerId, exportedAt: new Date().toISOString(), document: {
    title: document.title, fingerprint: document.fingerprint, format: document.format,
    ...(document.import ? { import: document.import } : {}), state: document.state,
  } });
  const text = JSON.stringify(value);
  if (new TextEncoder().encode(text).byteLength > readingBackupMaxBytes) throw new Error('backup_too_large');
  return text;
}

/** Results are restored only after the original is opened and verified on this device. */
export function restoreReadingBackup(document: ReadingDocument, ownerId: string, text: string, snapshot?: ReadingImportSnapshot): ReadingState {
  if (new TextEncoder().encode(text).byteLength > readingBackupMaxBytes) throw new Error('backup_too_large');
  const backup = backupSchema.parse(JSON.parse(text));
  const currentState = readingStateSchema.parse(document.state);
  if (backup.ownerId !== ownerId) throw new Error('backup_wrong_account');
  if (backup.document.fingerprint !== document.fingerprint || backup.document.format !== document.format) throw new Error('backup_wrong_document');
  const sourceImport = backup.document.import;
  const targetImport = document.import;
  const cards = backup.document.state.cards.map(card => {
    if (!card.sourceReference) return card;
    if (!sourceImport || !targetImport || card.sourceReference.snapshotId !== sourceImport.snapshotId || sourceImport.parser.id !== targetImport.parser.id || sourceImport.parser.version !== targetImport.parser.version) throw new Error('backup_invalid_reference');
    const sourceReference = { ...card.sourceReference, snapshotId: targetImport.snapshotId };
    if (sourceImport.snapshotId !== targetImport.snapshotId && (!snapshot || snapshot.documentId !== document.id || snapshot.snapshotId !== targetImport.snapshotId || snapshot.source.fingerprint !== document.fingerprint || !resolvesReference(snapshot, sourceReference))) throw new Error('backup_invalid_reference');
    return { ...card, sourceReference };
  });
  function merge<T extends { id: string }>(existing: T[], restored: T[]): T[] {
    const values = new Map(existing.map(value => [value.id, value]));
    for (const value of restored) {
      const current = values.get(value.id);
      if (current && JSON.stringify(current) !== JSON.stringify(value)) throw new Error('backup_conflict');
      values.set(value.id, value);
    }
    return [...values.values()];
  }
  return readingStateSchema.parse({
    ...currentState, syncMode: 'local', currentPage: backup.document.state.currentPage,
    cards: merge(currentState.cards, cards), marks: merge(currentState.marks || [], backup.document.state.marks || []),
  });
}
