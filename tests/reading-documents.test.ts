import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@libs/database', async () => {
  const { default: Database } = await import('better-sqlite3');
  const { drizzle } = await import('drizzle-orm/better-sqlite3');
  const tables = await import('../libs/database/schema/sqlite/reading');
  const sqlite = new Database(':memory:');
  sqlite.exec(`CREATE TABLE reading_document (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, fingerprint TEXT NOT NULL, title TEXT NOT NULL, format TEXT NOT NULL, state TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
    CREATE TABLE reading_import_snapshot (document_id TEXT PRIMARY KEY REFERENCES reading_document(id) ON DELETE CASCADE, snapshot_id TEXT NOT NULL, parser_id TEXT NOT NULL, parser_version TEXT NOT NULL, model_version INTEGER NOT NULL, payload TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE reading_card (id TEXT PRIMARY KEY, user_id TEXT, book_id TEXT NOT NULL, question TEXT NOT NULL, answer TEXT NOT NULL, evaluation TEXT NOT NULL, created_at INTEGER NOT NULL);`);
  return { db: drizzle(sqlite), readingDocument: tables.readingDocument, readingCard: tables.readingCard, readingImportSnapshot: tables.readingImportSnapshot };
});
import { db, readingDocument, readingCard, readingImportSnapshot } from '@libs/database';
import { fileFingerprint, legacyToCard, getReadingDocument, openReadingDocument, saveReadingDocument } from '../libs/reading/documents';
import { emptyReadingState, type ReadingCard } from '../libs/reading/session';
import { randomUUID } from 'node:crypto';
const fingerprint = fileFingerprint(new TextEncoder().encode('book one'));
const card = (): ReadingCard => ({ id: randomUUID(), createdAt: new Date().toISOString(), question: 'Same question', referenceAnswer: 'reference', sourceText: 'source', page: 2, top: 42, answer: 'draft', submitted: true, showReference: true, favorite: false, closed: true });
beforeEach(async () => { await db.delete(readingImportSnapshot); await db.delete(readingDocument); await db.delete(readingCard); });
describe('owner-scoped reading documents', () => {
  it('recognizes identical content under a different name and separates same-name content', async () => {
    const first = await openReadingDocument('guest:one', fingerprint, 'first.pdf', 'pdf');
    const renamed = await openReadingDocument('guest:one', fingerprint, 'renamed.pdf', 'pdf');
    const different = await openReadingDocument('guest:one', fileFingerprint(new TextEncoder().encode('other content')), 'first.pdf', 'pdf');
    expect(renamed.id).toBe(first.id); expect(different.id).not.toBe(first.id);
    const concurrent = await Promise.all(Array.from({ length: 4 }, () => openReadingDocument('guest:one', fingerprint, 'first.pdf', 'pdf')));
    expect(new Set(concurrent.map(document => document.id)).size).toBe(1);
  });
  it('separates Markdown and TXT interpretations of the same bytes, while aliases share records', async () => {
    const markdown = await openReadingDocument('guest:one', fingerprint, 'notes.md', 'markdown');
    const text = await openReadingDocument('guest:one', fingerprint, 'notes.txt', 'txt');
    const renamed = await openReadingDocument('guest:one', fingerprint, 'renamed.markdown', 'markdown');
    expect(markdown.id).not.toBe(text.id);
    expect(renamed.id).toBe(markdown.id);
    expect((await getReadingDocument('guest:one', text.id))?.format).toBe('txt');
  });
  it('round-trips independent cards, all answer states, progress and scale', async () => {
    const document = await openReadingDocument('user:one', fingerprint, 'first.pdf', 'pdf');
    const state = { cards: [card(), card()], currentPage: 2, scale: 2.25 };
    expect((await saveReadingDocument('user:one', document.id, 0, state)).status).toBe('saved');
    const restored = await getReadingDocument('user:one', document.id);
    expect(restored?.state).toEqual(state); expect(restored?.revision).toBe(1);
  });
  it('denies reads and writes for other accounts and visitors', async () => {
    for (const owner of ['user:a', 'guest:a']) {
      const document = await openReadingDocument(owner, fingerprint, 'first.pdf', 'pdf');
      for (const stranger of ['user:b', 'guest:b']) {
        expect(await getReadingDocument(stranger, document.id)).toBeNull();
        expect((await saveReadingDocument(stranger, document.id, 0, emptyReadingState())).status).toBe('missing');
      }
    }
  });
  it('rejects a stale writer without losing the newer data', async () => {
    const document = await openReadingDocument('user:a', fingerprint, 'first.pdf', 'pdf');
    const state = { ...emptyReadingState(), cards: [card()] };
    await saveReadingDocument('user:a', document.id, 0, state);
    expect((await saveReadingDocument('user:a', document.id, 0, emptyReadingState())).status).toBe('conflict');
    expect((await getReadingDocument('user:a', document.id))?.state).toEqual(state);
  });
  it('never guesses legacy identity by filename and leaves old records untouched', async () => {
    await db.insert(readingCard).values([
      { id: randomUUID(), userId: 'a', bookId: 'first.pdf', question: 'mine', answer: 'saved answer', evaluation: { page: 2, top: 12 } },
      { id: randomUUID(), userId: 'b', bookId: 'first.pdf', question: 'other user', answer: '', evaluation: {} },
      { id: randomUUID(), bookId: 'first.pdf', question: 'unowned', answer: '', evaluation: {} },
    ]);
    const owned = await openReadingDocument('user:a', fingerprint, 'first.pdf', 'pdf');
    const guest = await openReadingDocument('guest:a', fingerprint, 'first.pdf', 'pdf');
    expect(owned.state.cards).toEqual([]);
    expect(guest.state.cards).toEqual([]);
    expect(await db.select().from(readingCard)).toHaveLength(3);
  });
  it('converts legacy records with stable IDs and preserves answers and creation dates', () => {
    const legacy = { id: 'old-id', question: 'old question', answer: 'old answer', evaluation: { favorite: false, page: 3, top: 8 }, createdAt: '2026-01-01T00:00:00.000Z' };
    expect(legacyToCard(legacy)).toEqual(legacyToCard(legacy));
    expect(legacyToCard(legacy)).toMatchObject({ answer: 'old answer', favorite: false, page: 3, createdAt: legacy.createdAt });
  });
  it('propagates storage failures instead of silently writing a fallback JSON file', async () => {
    const failure = vi.spyOn(db, 'insert').mockImplementation(() => { throw new Error('storage offline'); });
    await expect(openReadingDocument('guest:a', fingerprint, 'first.pdf', 'pdf')).rejects.toThrow('storage offline');
    failure.mockRestore();
  });
});

import { getReadingImport, saveReadingImport } from '../libs/reading/imports';
import { referenceFor } from '../libs/reading/import-model';
describe('immutable reading imports', () => {
  it('backfills old records without changing state and freezes normalized content across reimports', async () => {
    const document = await openReadingDocument('guest:one', fingerprint, 'old.txt', 'txt');
    const state = { ...emptyReadingState(), cards: [card()], currentPage: 2 };
    await saveReadingDocument('guest:one', document.id, 0, state);
    const content = { title: 'old.txt', blocks: [{ id: 'p-1', paragraph: 1, text: 'Original passage', kind: 'paragraph' as const }], assets: { 'a.png': { bytes: new Uint8Array([1,2,3]), type: 'image/png' } } };
    const source = { kind: 'file' as const, name: 'old.txt', format: 'txt' as const, fingerprint, mediaType: 'text/plain', byteLength: 16 };
    const snapshot = await saveReadingImport('guest:one', document.id, source, content);
    expect(snapshot.resources[0]).toMatchObject({ path: 'a.png', byteLength: 3 });
    expect(snapshot.content).not.toHaveProperty('assets');
    const changed = await saveReadingImport('guest:one', document.id, { ...source, name: 'renamed.txt' }, { title: 'changed', blocks: [] });
    expect(changed).toEqual(snapshot);
    const restored = await getReadingDocument('guest:one', document.id);
    expect(restored?.state).toEqual(state); expect(restored?.revision).toBe(1);
    expect(restored?.import?.snapshotId).toBe(snapshot.snapshotId);
    expect(await getReadingImport('guest:other', document.id)).toBeNull();
    await expect(saveReadingImport('guest:other', document.id, source, content)).rejects.toThrow('not found');
  });
  it('saves versioned references, rejects foreign or missing blocks, and keeps legacy cards valid', async () => {
    const document = await openReadingDocument('user:one', fingerprint, 'book.txt', 'txt');
    const content = { title: 'book', blocks: [{ id: 'p-1', paragraph: 1, text: 'Original passage', kind: 'paragraph' as const }] };
    const snapshot = await saveReadingImport('user:one', document.id, { kind: 'file', name: 'book.txt', format: 'txt', fingerprint, mediaType: 'text/plain', byteLength: 16 }, content);
    const citation = { ...card(), page: 1, sourceReference: referenceFor(snapshot.snapshotId, 'txt', content, 1, 0) };
    const state = { ...emptyReadingState(), cards: [citation, card()] };
    expect((await saveReadingDocument('user:one', document.id, 0, state)).status).toBe('saved');
    expect((await getReadingDocument('user:one', document.id))?.state.cards).toEqual(state.cards);
    for (const sourceReference of [{ ...citation.sourceReference!, snapshotId: 'f'.repeat(64) }, { snapshotId: snapshot.snapshotId, locator: { kind: 'block' as const, blockId: 'missing', paragraph: 1 } }]) {
      expect((await saveReadingDocument('user:one', document.id, 1, { ...state, cards: [{ ...citation, sourceReference }] })).status).toBe('invalid_reference');
    }
    expect((await getReadingDocument('user:one', document.id))?.revision).toBe(1);
    expect(await getReadingImport('user:one', document.id)).toEqual(snapshot);
  });
});
