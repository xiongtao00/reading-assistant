import { describe, expect, it } from 'vitest';
import { migrateReadingVersion, previewReadingRelocation, validateManualRelocation } from '../libs/reading/content-update';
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
    const next = await imported('New introduction.\n\nUnique quotation.\n\nRepeated text. Repeated text.', 'b'.repeat(64));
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
  it('uses substantial surrounding context to distinguish an exact repeated quotation', async () => {
    const old = await imported('The section about migrating birds. A repeated quotation. Their seasonal route stays the same.', 'a'.repeat(64));
    const next = await imported('A new unrelated section. A repeated quotation. Different surroundings.\n\nThe section about migrating birds. A repeated quotation. Their seasonal route stays the same.', 'b'.repeat(64));
    old.document.state.cards = [card('A repeated quotation.')];
    const preview = previewReadingRelocation(old.document, old.snapshot, next.snapshot);
    expect(preview[0]).toMatchObject({ status: 'matched', method: 'context', ranges: [{ page: 2, text: 'A repeated quotation.' }] });
    const state = migrateReadingVersion(old.document, old.snapshot, next.document, next.snapshot, [`card:${old.document.state.cards[0].id}`]);
    expect(state.cards[0].relocatedFrom).toMatchObject({ recordId: old.document.id, resultId: old.document.state.cards[0].id, method: 'context' });
    const tied = await imported('The section about migrating birds. A repeated quotation. Their seasonal route stays the same.\n\nThe section about migrating birds. A repeated quotation. Their seasonal route stays the same.', 'c'.repeat(64));
    expect(previewReadingRelocation(old.document, old.snapshot, tied.snapshot)[0].status).toBe('ambiguous');
  });
  it('copies a manually selected changed passage with provenance and retains old answers', async () => {
    const old = await imported('A previous quotation.', 'a'.repeat(64));
    const next = await imported('Rewritten replacement.', 'b'.repeat(64));
    old.document.state.cards = [card('A previous quotation.')];
    const id = `card:${old.document.state.cards[0].id}`;
    const manual = { id, quote: 'Rewritten replacement.', page: 1, top: 15, ranges: [{ page: 1, start: 0, end: 22, text: 'Rewritten replacement.' }] };
    const state = migrateReadingVersion(old.document, old.snapshot, next.document, next.snapshot, [id], [manual]);
    expect(state.cards[0]).toMatchObject({ sourceText: manual.quote, page: 1, top: 15, answer: 'Saved answer', referenceAnswer: 'Reference', relocatedFrom: { recordId: old.document.id, snapshotId: old.snapshot.snapshotId, resultId: old.document.state.cards[0].id, sourceText: 'A previous quotation.', method: 'manual' } });
    expect(state.cards[0].id).not.toBe(old.document.state.cards[0].id);
    expect(old.document.state.cards[0].sourceText).toBe('A previous quotation.');
    expect(() => validateManualRelocation(next.snapshot, { ...manual, quote: 'Invented text' })).toThrow();
    expect(() => validateManualRelocation(next.snapshot, { ...manual, ranges: [{ ...manual.ranges[0], page: 2 }] })).toThrow();
    expect(() => migrateReadingVersion(old.document, old.snapshot, next.document, next.snapshot, [id], [manual, manual])).toThrow('invalid_relocation');
    expect(() => migrateReadingVersion(old.document, old.snapshot, next.document, next.snapshot, ['card:unknown'], [{ ...manual, id: 'card:unknown' }])).toThrow('invalid_relocation');
  });
  it('validates PDF selections against their new page text without copying old coordinates', async () => {
    const old = await imported('Old PDF quotation.', 'a'.repeat(64));
    const next = await imported('New PDF quotation.', 'b'.repeat(64));
    old.document.format = next.document.format = 'pdf';
    if (old.snapshot.source.kind === 'file') old.snapshot.source.format = 'pdf';
    if (next.snapshot.source.kind === 'file') next.snapshot.source.format = 'pdf';
    next.snapshot.content.blocks[0].page = 2;
    old.document.state.cards = [card('Old PDF quotation.')];
    old.document.state.cards[0].top = 900;
    const id = `card:${old.document.state.cards[0].id}`;
    const manual = { id, quote: 'New PDF quotation.', page: 2, top: 45, ranges: [{ page: 2, start: 0, end: 18, text: 'New PDF quotation.' }] };
    const state = migrateReadingVersion(old.document, old.snapshot, next.document, next.snapshot, [id], [manual]);
    expect(state.cards[0]).toMatchObject({ page: 2, top: 45, sourceReference: { snapshotId: next.snapshot.snapshotId, locator: { kind: 'page', page: 2, top: 45 } } });
    expect(() => validateManualRelocation(next.snapshot, { ...manual, page: 1, ranges: [{ ...manual.ranges[0], page: 1 }] })).toThrow('invalid_relocation');
  });
});
