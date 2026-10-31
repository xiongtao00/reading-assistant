import { describe, expect, it } from 'vitest';
import { exportReadingBackup, restoreReadingBackup } from '../libs/reading/backup';
import { emptyReadingState, type ReadingDocument } from '../libs/reading/session';
import type { ReadingImportSnapshot } from '../libs/reading/import-model';

const cardId = '00000000-0000-4000-8000-000000000001';
const document = (): ReadingDocument => ({
  id: 'a'.repeat(64), title: 'Private book.txt', fingerprint: 'b'.repeat(64), format: 'txt', revision: 7, storageKey: 'must-not-export',
  state: { ...emptyReadingState(), syncMode: 'full', currentPage: 3, cards: [{
    id: cardId, mode: 'ask', question: 'My question', sourceText: 'Selected excerpt', referenceAnswer: 'Answer',
    createdAt: '2026-10-31T00:00:00.000Z', page: 1, top: 0, answer: '', submitted: true, showReference: true, favorite: true, closed: false,
  }], marks: [{ id: '00000000-0000-4000-8000-000000000002', sourceText: 'Marked excerpt', page: 1 }] },
});
describe('portable reading results backup', () => {
  it('exports results without storage credentials and restores them locally against the original', () => {
    const source = document(); const backup = exportReadingBackup(source, 'account-a');
    expect(backup).not.toContain('must-not-export');
    const target = { ...source, id: 'c'.repeat(64), revision: 0, state: { ...emptyReadingState(), scale: 2 } };
    const restored = restoreReadingBackup(target, 'account-a', backup);
    expect(restored.cards).toEqual(source.state.cards); expect(restored.marks).toEqual(source.state.marks);
    expect(restored.syncMode).toBe('local'); expect(restored.currentPage).toBe(3); expect(restored.scale).toBe(2);
  });
  it('rejects a different account, original, or file interpretation', () => {
    const source = document(); const backup = exportReadingBackup(source, 'account-a');
    expect(() => restoreReadingBackup(source, 'account-b', backup)).toThrow('backup_wrong_account');
    expect(() => restoreReadingBackup({ ...source, fingerprint: 'e'.repeat(64) }, 'account-a', backup)).toThrow('backup_wrong_document');
    expect(() => restoreReadingBackup({ ...source, format: 'markdown' }, 'account-a', backup)).toThrow('backup_wrong_document');
  });
  it('merges without duplicates and refuses conflicting edits without mutating current state', () => {
    const source = document(); const backup = exportReadingBackup(source, 'account-a');
    expect(restoreReadingBackup(source, 'account-a', backup).cards).toHaveLength(1);
    const before = structuredClone(source);
    const changed = JSON.parse(backup); changed.document.state.cards[0].question = 'A competing edit';
    expect(() => restoreReadingBackup(source, 'account-a', JSON.stringify(changed))).toThrow('backup_conflict');
    expect(source).toEqual(before);
  });
  it('rebinds citations to a verified local snapshot only for the same original and parser', () => {
    const source = document();
    source.import = { snapshotId: 'd'.repeat(64), modelVersion: 1, parser: { id: 'reading-txt', version: '1' } };
    source.state.cards[0].sourceReference = { snapshotId: source.import.snapshotId, locator: { kind: 'block', blockId: 'p-1', paragraph: 1 } };
    const target = { ...source, import: { ...source.import, snapshotId: 'e'.repeat(64) }, state: emptyReadingState() };
    const snapshot: ReadingImportSnapshot = { ...target.import, documentId: target.id, createdAt: '2026-10-31T00:00:00.000Z', source: { kind: 'file', name: target.title, format: 'txt', fingerprint: target.fingerprint, mediaType: 'text/plain', byteLength: 10 }, content: { title: target.title, blocks: [{ id: 'p-1', paragraph: 1, kind: 'paragraph', text: 'Selected excerpt' }] }, resources: [] };
    const backup = exportReadingBackup(source, 'account-a');
    expect(() => restoreReadingBackup(target, 'account-a', backup)).toThrow('backup_invalid_reference');
    expect(restoreReadingBackup(target, 'account-a', backup, snapshot).cards[0].sourceReference?.snapshotId).toBe(target.import.snapshotId);
    expect(() => restoreReadingBackup(target, 'account-a', backup, { ...snapshot, content: { title: '', blocks: [] } })).toThrow('backup_invalid_reference');
  });
});
