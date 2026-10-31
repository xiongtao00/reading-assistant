import { describe, expect, it } from 'vitest';
import { migrateReadingVersion, previewReadingRelocation } from '../libs/reading/content-update';
import { createLocalReadingSnapshot, parseLocalReadingFile } from '../libs/reading/import-parser.client';
import { emptyReadingState, type ReadingDocument, type ReadingCard } from '../libs/reading/session';

async function imported(text: string, id: string) {
  const file = new File([text], 'book.txt', { type: 'text/plain' });
  const parsed = await parseLocalReadingFile(file);
  const snapshot = await createLocalReadingSnapshot(id, file, parsed);
  const document: ReadingDocument = { id, title: file.name, format: 'txt', fingerprint: parsed.fingerprint, revision: 0,
    import: { snapshotId: snapshot.snapshotId, modelVersion: 1, parser: snapshot.parser }, state: { ...emptyReadingState(), syncMode: 'local' } };
  return { document, snapshot };
}
const card = (sourceText: string): ReadingCard => ({ id: crypto.randomUUID(), createdAt: new Date().toISOString(), question: 'Explain this passage', sourceText,
  page: 1, top: 20, answer: 'Saved answer', referenceAnswer: 'Reference', submitted: true, showReference: false, favorite: true, closed: false });

describe('content version citation relocation', () => {
  it('previews unique, ambiguous and deleted quotations without changing either original', async () => {
    const old = await imported('Unique quotation. Repeated text. Removed text.', 'a'.repeat(64));
    const next = await imported('New introduction.\n\nUnique quotation. Repeated text. Repeated text.', 'b'.repeat(64));
    old.document.state.cards = [card('Unique quotation.'), card('Repeated text.'), card('Removed text.')];
    const preview = previewReadingRelocation(old.document, old.snapshot, next.snapshot);
    expect(preview.map(item => item.status)).toEqual(['matched', 'ambiguous', 'missing']);
    expect(preview[0].ranges?.[0]).toMatchObject({ page: 2, text: 'Unique quotation.' });
    expect(old.document.state.cards).toHaveLength(3); expect(next.document.state.cards).toHaveLength(0);
  });
  it('creates fresh result IDs and references, sharing only the logical identity', async () => {
    const old = await imported('A stable quotation.', 'a'.repeat(64));
    const next = await imported('Introduction.\n\nA stable quotation.', 'b'.repeat(64));
    old.document.state.cards = [card('A stable quotation.')];
    old.document.state.syncMode = 'full';
    const migrated = migrateReadingVersion(old.document, old.snapshot, next.document, next.snapshot, [`card:${old.document.state.cards[0].id}`]);
    expect(migrated.identity?.documentId).toBe(old.document.id);
    expect(migrated.identity?.previousRecordId).toBe(old.document.id);
    expect(migrated.identity?.contentVersionId).toMatch(/^[0-9a-f-]{36}$/);
    expect(migrated.syncMode).toBe('local');
    expect(migrated.cards[0].id).not.toBe(old.document.state.cards[0].id);
    expect(migrated.cards[0]).toMatchObject({ page: 2, top: 0, answer: 'Saved answer', sourceReference: { snapshotId: next.snapshot.snapshotId, locator: { kind: 'block', paragraph: 2 } } });
    expect(old.document.state.cards[0].sourceReference).toBeUndefined();
  });
  it('refuses unconfirmed, unresolved or mismatched migrations', async () => {
    const old = await imported('Repeated.', 'a'.repeat(64));
    const next = await imported('Repeated. Repeated.', 'b'.repeat(64));
    old.document.state.cards = [card('Repeated.')];
    expect(() => migrateReadingVersion(old.document, old.snapshot, next.document, next.snapshot, [`card:${old.document.state.cards[0].id}`])).toThrow('invalid_relocation');
    expect(() => migrateReadingVersion(old.document, old.snapshot, next.document, next.snapshot, ['card:unknown'])).toThrow('invalid_relocation');
    expect(() => migrateReadingVersion(old.document, old.snapshot, old.document, old.snapshot, [])).toThrow('invalid_version_target');
    expect(() => previewReadingRelocation(old.document, { ...old.snapshot, documentId: next.document.id }, next.snapshot)).toThrow('invalid_version_source');
  });
  it('requires review for PDF coordinates even if the quotation occurs once', async () => {
    const old = await imported('PDF quotation.', 'a'.repeat(64));
    const next = await imported('Changed PDF quotation.', 'b'.repeat(64));
    old.document.format = 'pdf'; old.document.state.cards = [card('PDF quotation.')];
    if (old.snapshot.source.kind === 'file') old.snapshot.source.format = 'pdf';
    if (next.snapshot.source.kind === 'file') next.snapshot.source.format = 'pdf';
    expect(previewReadingRelocation(old.document, old.snapshot, next.snapshot)[0].status).toBe('pdfReview');
  });
  it('does not relocate quotations or ranges that do not belong to the old original', async () => {
    const old = await imported('Original quotation.', 'a'.repeat(64));
    const next = await imported('Invented quotation. Original quotation.', 'b'.repeat(64));
    old.document.state.cards = [card('Invented quotation.'), { ...card('Original quotation.'), sourceRanges: [{ page: 1, start: 2, end: 21, text: 'Original quotation.' }] }];
    expect(previewReadingRelocation(old.document, old.snapshot, next.snapshot).map(item => item.status)).toEqual(['missing', 'missing']);
  });
});
