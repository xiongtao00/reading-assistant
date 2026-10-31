import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@libs/database', async () => {
  const { default: Database } = await import('better-sqlite3');
  const { drizzle } = await import('drizzle-orm/better-sqlite3');
  const tables = await import('../libs/database/schema/sqlite/reading');
  const sqlite = new Database(':memory:');
  sqlite.exec(`CREATE TABLE reading_document (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, fingerprint TEXT NOT NULL, storage_key TEXT, title TEXT NOT NULL, format TEXT NOT NULL, state TEXT NOT NULL, sync_mode TEXT NOT NULL DEFAULT 'local', deleted_at INTEGER, purge_at INTEGER, revision INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
    CREATE TABLE reading_document_version (id TEXT PRIMARY KEY, document_id TEXT NOT NULL REFERENCES reading_document(id) ON DELETE CASCADE, fingerprint TEXT NOT NULL, created_at INTEGER NOT NULL, UNIQUE(document_id, fingerprint));
    CREATE TABLE reading_import_snapshot (document_id TEXT PRIMARY KEY REFERENCES reading_document(id) ON DELETE CASCADE, snapshot_id TEXT NOT NULL, parser_id TEXT NOT NULL, parser_version TEXT NOT NULL, model_version INTEGER NOT NULL, payload TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE reading_web_page (document_id TEXT PRIMARY KEY REFERENCES reading_document(id) ON DELETE CASCADE, url TEXT NOT NULL, fetched_at TEXT NOT NULL, checked_at TEXT NOT NULL);
    CREATE TABLE reading_web_image (id TEXT PRIMARY KEY, document_id TEXT NOT NULL REFERENCES reading_document(id) ON DELETE CASCADE, path TEXT NOT NULL, media_type TEXT NOT NULL, data TEXT NOT NULL);
    CREATE TABLE reading_card (id TEXT PRIMARY KEY, user_id TEXT, book_id TEXT NOT NULL, question TEXT NOT NULL, answer TEXT NOT NULL, evaluation TEXT NOT NULL, created_at INTEGER NOT NULL);`);
  return { readingDocumentVersion: tables.readingDocumentVersion, db: drizzle(sqlite), readingDocument: tables.readingDocument, readingCard: tables.readingCard, readingImportSnapshot: tables.readingImportSnapshot, readingWebPage: tables.readingWebPage, readingWebImage: tables.readingWebImage };
});
import { db, readingDocument, readingCard, readingImportSnapshot, readingWebPage, readingWebImage } from '@libs/database';
import { fileFingerprint, legacyToCard, getReadingDocument, openReadingDocument, registerSyncedReadingDocument, saveReadingDocument, trashReadingDocument, restoreReadingDocument, listReadingDocuments, listTrashedReadingDocuments, purgeExpiredReadingDocuments } from '../libs/reading/documents';
import { emptyReadingState, type ReadingCard } from '../libs/reading/session';
import { randomUUID } from 'node:crypto';
import { ensureReadingVersion } from '../libs/reading/versions.server';
const fingerprint = fileFingerprint(new TextEncoder().encode('book one'));
const card = (): ReadingCard => ({ id: randomUUID(), createdAt: new Date().toISOString(), question: 'Same question', referenceAnswer: 'reference', sourceText: 'source', page: 2, top: 42, answer: 'draft', submitted: true, showReference: true, favorite: false, closed: true });
beforeEach(async () => { await db.delete(readingWebImage); await db.delete(readingWebPage); await db.delete(readingImportSnapshot); await db.delete(readingDocument); await db.delete(readingCard); });
describe('owner-scoped reading documents', () => {
  it('lists only recoverable trash metadata for its owner', async () => {
    const first = await openReadingDocument('user:trash', fingerprint, 'Deleted.txt', 'txt');
    const other = await openReadingDocument('user:other-trash', fingerprint, 'Other.txt', 'txt');
    const now = new Date('2026-10-31T00:00:00Z');
    await trashReadingDocument('user:trash', first.id, now);
    await trashReadingDocument('user:other-trash', other.id, now);
    const entries = await listTrashedReadingDocuments('user:trash', now);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ id: first.id, title: 'Deleted.txt', format: 'txt' });
    expect(entries[0]).not.toHaveProperty('state');
    expect(entries[0]).not.toHaveProperty('fingerprint');
    expect(await listTrashedReadingDocuments('user:trash', new Date('2026-11-30T00:00:00Z'))).toEqual([]);
    await restoreReadingDocument('user:trash', first.id, now);
    expect(await listTrashedReadingDocuments('user:trash', now)).toEqual([]);
  });
  it('registers a device-generated identity only on explicit cloud sync and preserves owner isolation', async () => {
    const input = { id: 'f'.repeat(64), fingerprint, title: 'Device book', format: 'txt' as const, syncMode: 'progress' as const };
    const result = await registerSyncedReadingDocument('user:device', input);
    expect(result.status).toBe('ready');
    expect(await getReadingImport('user:device', input.id)).toBeNull();
    expect((await registerSyncedReadingDocument('user:device', input)).status).toBe('ready');
    expect((await registerSyncedReadingDocument('user:stranger', input)).status).toBe('conflict');
    const duplicate = await registerSyncedReadingDocument('user:device', { ...input, id: 'e'.repeat(64) });
    expect(duplicate.status).toBe('association_required');
    const state = { ...emptyReadingState(), syncMode: 'progress' as const, cards: [{ ...card(), sourceReference: { snapshotId: 'b'.repeat(64), locator: { kind: 'page' as const, page: 1, top: 0 } } }] };
    expect((await saveReadingDocument('user:device', input.id, 0, state)).status).toBe('saved');
    expect(await getReadingImport('user:device', input.id)).toBeNull();
  });
  it('preserves relocation provenance and omitted citation fields from older clients', async () => {
    const document = await openReadingDocument('user:compat', fingerprint, 'compat.txt', 'txt');
    const old = { ...card(), sourceText: 'Old passage', relocatedFrom: { recordId: document.id, snapshotId: 'a'.repeat(64), resultId: randomUUID(), sourceText: 'Previous passage', method: 'manual' as const } };
    const state = { ...emptyReadingState(), syncMode: 'progress' as const, cards: [old] };
    const saved = await saveReadingDocument('user:compat', document.id, 0, state);
    expect(saved.status).toBe('saved');
    const legacy = { ...emptyReadingState(), syncMode: 'progress' as const, cards: [{ ...old, sourceText: 'Old passage' }].map(({ relocatedFrom: _ignored, sourceReference: _reference, ...value }) => value) };
    const next = await saveReadingDocument('user:compat', document.id, 1, legacy);
    expect(next.status).toBe('saved');
    expect((await getReadingDocument('user:compat', document.id))?.state.cards[0]).toMatchObject({ sourceText: 'Old passage', relocatedFrom: old.relocatedFrom });
    const changed = await saveReadingDocument('user:compat', document.id, 2, { ...legacy, cards: [{ ...legacy.cards[0], sourceText: 'Changed without reference' }] });
    expect(changed.status).toBe('invalid_reference');
  });
  it('preserves logical/content identity across synchronization and older-client saves', async () => {
    const identity = { documentId: 'a'.repeat(64), contentVersionId: crypto.randomUUID(), previousRecordId: 'b'.repeat(64) };
    const input = { id: 'f'.repeat(64), fingerprint, title: 'Updated file', format: 'txt' as const, syncMode: 'progress' as const, identity };
    expect((await registerSyncedReadingDocument('user:versions', input)).status).toBe('ready');
    expect((await ensureReadingVersion('user:versions', input.id, fingerprint))?.id).toBe(identity.contentVersionId);
    expect((await getReadingDocument('user:versions', input.id))?.state.identity).toEqual(identity);
    const saved = await saveReadingDocument('user:versions', input.id, 0, { ...emptyReadingState(), syncMode: 'progress' });
    expect(saved.status).toBe('saved');
    expect((await getReadingDocument('user:versions', input.id))?.state.identity).toEqual(identity);
    const changed = await saveReadingDocument('user:versions', input.id, 1, { ...emptyReadingState(), syncMode: 'progress', identity: { ...identity, documentId: 'e'.repeat(64) } });
    expect(changed.status).toBe('conflict');
  });
  it('revokes cloud snapshot and image access while a document is in trash', async () => {
    const document = await openReadingDocument('user:deleted-assets', fingerprint, 'book.txt', 'txt');
    await saveReadingImport('user:deleted-assets', document.id, { kind: 'file', name: 'book.txt', format: 'txt', fingerprint, mediaType: 'text/plain', byteLength: 4 }, { title: 'book', blocks: [{ id: 'p1', text: 'book', page: 1 }] });
    await db.insert(readingWebImage).values({ id: `${document.id}:cover`, documentId: document.id, path: 'cover', mediaType: 'image/png', data: 'aGVsbG8=' });
    expect(await getReadingImport('user:deleted-assets', document.id)).not.toBeNull();
    expect(await getWebImage('user:deleted-assets', document.id, 'cover')).not.toBeNull();
    const now = new Date();
    await trashReadingDocument('user:deleted-assets', document.id, now);
    expect(await getReadingImport('user:deleted-assets', document.id)).toBeNull();
    expect(await getWebImage('user:deleted-assets', document.id, 'cover')).toBeNull();
    await restoreReadingDocument('user:deleted-assets', document.id, now);
    expect(await getReadingImport('user:deleted-assets', document.id)).not.toBeNull();
    expect(await getWebImage('user:deleted-assets', document.id, 'cover')).not.toBeNull();
  });
  it('creates immutable content versions without duplicates and checks ownership', async () => {
    const document = await openReadingDocument('user:versions', fingerprint, 'book.pdf', 'pdf');
    const results = await Promise.all(Array.from({ length: 4 }, () => ensureReadingVersion('user:versions', document.id, fingerprint)));
    expect(new Set(results.map(version => version?.id)).size).toBe(1);
    const changed = await ensureReadingVersion('user:versions', document.id, fileFingerprint(new TextEncoder().encode('new version')));
    expect(changed?.id).not.toBe(results[0]?.id);
    expect(changed?.documentId).toBe(document.id);
    expect(await ensureReadingVersion('user:stranger', document.id, fingerprint)).toBeNull();
    await trashReadingDocument('user:versions', document.id);
    expect(await ensureReadingVersion('user:versions', document.id, fingerprint)).toBeNull();
  });
  it('moves documents to a 30-day trash window and restores them without losing state', async () => {
    const document = await openReadingDocument('user:trash', fingerprint, 'trash.pdf', 'pdf');
    const now = new Date('2026-01-01T00:00:00.000Z');
    expect(await trashReadingDocument('user:trash', document.id, now)).toBe(true);
    expect(await getReadingDocument('user:trash', document.id)).toBeNull();
    expect(await listReadingDocuments('user:trash')).toHaveLength(0);
    expect(await restoreReadingDocument('user:trash', document.id, now)).toBe(true);
    expect((await getReadingDocument('user:trash', document.id))?.id).toBe(document.id);
  });
  it('purges documents after their recovery window', async () => {
    const document = await openReadingDocument('user:purge', fingerprint, 'purge.pdf', 'pdf');
    const now = new Date('2026-01-01T00:00:00.000Z');
    await trashReadingDocument('user:purge', document.id, now);
    expect(await restoreReadingDocument('user:purge', document.id, new Date('2026-01-31T00:00:00.000Z'))).toBe(false);
    expect(await purgeExpiredReadingDocuments(new Date('2026-01-31T00:00:01.000Z'))).toContain(document.id);
    expect(await getReadingDocument('user:purge', document.id)).toBeNull();
  });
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

import { createReadingImportSnapshot, getReadingImport, saveReadingImport, saveDeviceReadingSnapshot } from '../libs/reading/imports';
import { referenceFor } from '../libs/reading/import-model';
describe('immutable reading imports', () => {
  it('keeps URL-only imports transient unless history is explicitly requested', async () => {
    const { importWebPage } = await import('../libs/reading/web-service.server');
    const fetcher = vi.fn(async (url: string) => ({ url, bytes: new TextEncoder().encode(readingWebHtml()), contentType: 'text/html' }));
    const result = await importWebPage('user:url-only', { url: 'https://articles.test/url-only', preserveHistory: false }, fetcher);
    expect(result.snapshot.content.blocks.length).toBeGreaterThan(0);
    expect(result.snapshot.resources).toEqual([]);
    expect(await getReadingImport('user:url-only', result.document.id)).toBeNull();
    expect(await db.select().from(readingWebPage)).toHaveLength(1);
  });
  it('persists an explicitly full-synced device snapshot without changing its citation identity', async () => {
    const id = 'd'.repeat(64);
    await registerSyncedReadingDocument('user:full-device', { id, fingerprint, title: 'local.txt', format: 'txt', syncMode: 'full' });
    const snapshot = createReadingImportSnapshot(id, { kind: 'file', name: 'local.txt', format: 'txt', fingerprint, mediaType: 'text/plain', byteLength: 16 }, { title: 'Local file', blocks: [{ id: 'p-1', kind: 'paragraph', paragraph: 1, text: 'The local source passage.' }] });
    await saveDeviceReadingSnapshot('user:full-device', snapshot);
    expect(await getReadingImport('user:full-device', id)).toEqual(snapshot);
    const state = { ...emptyReadingState(), syncMode: 'full' as const, cards: [{ ...card(), sourceReference: { snapshotId: snapshot.snapshotId, locator: { kind: 'block' as const, blockId: 'p-1', paragraph: 1 } } }] };
    expect((await saveReadingDocument('user:full-device', id, 0, state)).status).toBe('saved');
    await expect(saveDeviceReadingSnapshot('user:stranger', snapshot)).rejects.toThrow('not found');
  });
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


import { importWebPage, getWebImage, listWebVersions } from '../libs/reading/web-service.server';
import { readingWebHtml } from './e2e/fixtures/reading-web';
import { docxPicture } from './e2e/fixtures/reading-docx';
describe('immutable web versions and resources', () => {
  it('defaults account web results to cloud sync while keeping local file defaults local', async () => {
    const fetcher = vi.fn(async (url: string) => ({ bytes: url.endsWith('.png') ? docxPicture : new TextEncoder().encode(readingWebHtml()), contentType: url.endsWith('.png') ? 'image/png' : 'text/html', url }));
    const imported = await importWebPage('user:web-default', { url: 'https://articles.test/default-sync' }, fetcher);
    expect(imported.document.state.syncMode).toBe('progress');
    const state = { ...imported.document.state, currentPage: 2, cards: [card()] };
    expect((await saveReadingDocument('user:web-default', imported.document.id, 0, state)).status).toBe('saved');
    expect((await getReadingDocument('user:web-default', imported.document.id))?.state).toEqual(state);
    const local = await openReadingDocument('user:web-default', fingerprint, 'local.txt', 'txt');
    expect(local.state.syncMode).toBe('local');
    expect((await saveReadingDocument('user:web-default', local.id, 0, { ...local.state, currentPage: 2 })).status).toBe('local');
  });
  it('refetches URL opens, reuses unchanged content and keeps old answers bound to history', async () => {
    let version = 1, imageFails = false;
    const fetcher = vi.fn(async (url: string) => {
      if (url.endsWith('.png')) { if (imageFails) throw new Error('Image unavailable'); return { bytes: docxPicture, contentType: 'image/png', url }; }
      return { bytes: new TextEncoder().encode(readingWebHtml(version)), contentType: 'text/html; charset=UTF-8', url };
    });
    const first = await importWebPage('guest:one', { url: 'https://articles.test/story#one' }, fetcher);
    expect(first.document.format).toBe('web'); expect(first.snapshot.resources).toHaveLength(1);
    const image = await getWebImage('guest:one', first.document.id, first.snapshot.resources[0].path);
    expect(image?.bytes).toEqual(docxPicture); expect(await getWebImage('guest:other', first.document.id, first.snapshot.resources[0].path)).toBeNull();
    const c = { ...card(), page: 1, sourceReference: referenceFor(first.snapshot.snapshotId, 'web', first.snapshot.content, 1, 0) };
    await saveReadingDocument('guest:one', first.document.id, 0, { ...emptyReadingState(), cards: [c] });
    const requests = fetcher.mock.calls.length;
    const reopened = await importWebPage('guest:one', { url: 'https://articles.test/story' }, fetcher);
    expect(reopened.document.id).toBe(first.document.id); expect(reopened.unchanged).toBe(true);
    expect(fetcher.mock.calls.length).toBeGreaterThan(requests);
    imageFails = true;
    const unchanged = await importWebPage('guest:one', { documentId: first.document.id }, fetcher);
    expect(unchanged.unchanged).toBe(true); expect(unchanged.snapshot).toEqual(first.snapshot);
    version = 2;
    const second = await importWebPage('guest:one', { url: 'https://articles.test/story' }, fetcher);
    expect(second.document.id).not.toBe(first.document.id); expect(second.document.state.cards).toEqual([]);
    expect(second.snapshot.source).toMatchObject({ previousDocumentId: first.document.id });
    expect((await getReadingDocument('guest:one', first.document.id))?.state.cards[0]).toEqual(c);
    expect(await getReadingImport('guest:one', first.document.id)).toEqual(first.snapshot);
    expect(await listWebVersions('guest:one', first.document.id)).toHaveLength(2);
    expect(await listWebVersions('guest:other', first.document.id)).toEqual([]);
    await expect(importWebPage('guest:other', { documentId: first.document.id }, fetcher)).rejects.toThrow('not_found');
    const other = await importWebPage('guest:other', { url: 'https://articles.test/story' }, fetcher);
    expect(other.document.id).not.toBe(second.document.id);
  });
  it('keeps failed imports out of version history and sanitizes SVG resources', async () => {
    const bad = vi.fn(async (url: string) => ({ bytes: new TextEncoder().encode('<html><body>Loading...</body></html>'), contentType: 'text/html', url }));
    await expect(importWebPage('user:one', { url: 'https://articles.test/empty' }, bad)).rejects.toThrow('no_article');
    expect(await db.select().from(readingWebPage)).toHaveLength(0);
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" onload="bad()"><script>bad()</script><foreignObject>bad</foreignObject><image href="http://127.0.0.1/private"/><rect width="10" height="10" fill="green"/></svg>';
    const fetcher = vi.fn(async (url: string) => ({ bytes: new TextEncoder().encode(url.endsWith('.png') ? svg : readingWebHtml()), contentType: url.endsWith('.png') ? 'image/svg+xml' : 'text/html', url }));
    const imported = await importWebPage('user:one', { url: 'https://articles.test/svg' }, fetcher);
    const asset = await getWebImage('user:one', imported.document.id, imported.snapshot.resources[0].path);
    expect(asset?.bytes.toString()).toContain('<rect'); expect(asset?.bytes.toString()).not.toMatch(/script|foreignObject|onload|127.0.0.1/);
  });
});


import { readingConfig } from '../config/reading';
it('selects web images deterministically when the total resource budget is reached', async () => {
  const previousLimit = readingConfig.web.maxImageTotalBytes;
  readingConfig.web.maxImageTotalBytes = docxPicture.byteLength * 2;
  let reverse = false;
  const fetcher = vi.fn(async (url: string) => {
    if (url.endsWith('.png')) {
      const index = url.includes('/a.png') ? 0 : url.includes('/b.png') ? 1 : 2;
      await new Promise(resolve => setTimeout(resolve, (reverse ? index : 2-index) * 5));
      return { bytes: docxPicture, contentType: 'image/png', url };
    }
    return { bytes: new TextEncoder().encode(readingWebHtml().replace('<figure>', '<figure><img src="/a.png"/><img src="/b.png"/>')), contentType: 'text/html', url };
  });
  try {
    const first = await importWebPage('guest:budget', { url: 'https://articles.test/budget' }, fetcher);
    const paths = first.snapshot.resources.map(resource => resource.path);
    expect(paths).toEqual(['a.png','b.png'].map(name => fileFingerprint(new TextEncoder().encode(`https://articles.test/${name}`))));
    reverse = true;
    const again = await importWebPage('guest:budget', { documentId: first.document.id }, fetcher);
    expect(again.document.id).toBe(first.document.id); expect(again.unchanged).toBe(true);
  } finally { readingConfig.web.maxImageTotalBytes = previousLimit; }
});

it('retries a transient image failure and saves all chapter resources', async () => {
  const { ReadingWebError } = await import('../libs/reading/web-network.server');
  const counts = new Map<string, number>();
  const fetcher = vi.fn(async (url: string) => {
    if (url.endsWith('.png')) {
      const count = (counts.get(url) || 0) + 1; counts.set(url, count);
      if (url.endsWith('/chapter-3.png') && count === 1) throw new ReadingWebError('fetch_timeout');
      return { bytes: docxPicture, contentType: 'image/png', url };
    }
    const images = Array.from({ length: 18 }, (_, i) => `<img src="/chapter-${i}.png"/>`).join('');
    return { bytes: new TextEncoder().encode(readingWebHtml().replace('<figure>', `${images}<figure>`)), contentType: 'text/html', url };
  });
  const result = await importWebPage('guest:chapter-images', { url: 'https://articles.test/chapter' }, fetcher);
  expect(result.snapshot.resources).toHaveLength(19);
  expect(counts.get('https://articles.test/chapter-3.png')).toBe(2);
});

it('aborts an external cancelled web fetch before persisting a version and releases the import slot', async () => {
  const controller = new AbortController(); let started!: () => void;
  const pending = new Promise<void>(resolve => { started = resolve; });
  const fetcher = vi.fn(async (url: string, options: { signal?: AbortSignal }) => {
    if (!url.endsWith('.png')) return { bytes: new TextEncoder().encode(readingWebHtml()), contentType: 'text/html', url };
    started(); return new Promise<never>((_, reject) => options.signal!.addEventListener('abort', () => reject(options.signal!.reason), { once: true }));
  });
  const task = importWebPage('guest:cancelled', { url: 'https://articles.test/cancelled' }, fetcher, controller.signal);
  await pending; controller.abort(); await expect(task).rejects.toThrow();
  expect(await db.select().from(readingWebPage)).toHaveLength(0);
  const retry = await importWebPage('guest:cancelled', { url: 'https://articles.test/cancelled' }, async url => ({ bytes: url.endsWith('.png') ? docxPicture : new TextEncoder().encode(readingWebHtml()), contentType: url.endsWith('.png') ? 'image/png' : 'text/html', url }));
  expect(retry.snapshot.resources).toHaveLength(1);
});

import { readingAnimatedGif } from './e2e/fixtures/reading-animated';
it('archives large animated GIFs without flattening frames or dropping later images', async () => {
  const gifs = [readingAnimatedGif(7 * 1024 * 1024), readingAnimatedGif(4 * 1024 * 1024), readingAnimatedGif(3 * 1024 * 1024)];
  const fetcher = vi.fn(async (url: string, options: { maxBytes: number }) => {
    if (url.endsWith('.png')) return { bytes: docxPicture, contentType: 'image/png', url };
    const index = /\/gif-(\d)/.exec(url)?.[1];
    if (index !== undefined) {
      expect(options.maxBytes).toBeGreaterThanOrEqual(gifs[Number(index)].byteLength);
      return { bytes: gifs[Number(index)], contentType: 'image/gif', url };
    }
    return { bytes: new TextEncoder().encode(readingWebHtml().replace('<figure>', '<figure>' + gifs.map((_, i) => `<img src="/gif-${i}"/>`).join(''))), contentType: 'text/html', url };
  });
  const result = await importWebPage('guest:large-gifs', { url: 'https://articles.test/gifs' }, fetcher);
  expect(result.snapshot.resources).toHaveLength(4);
  for (let i = 0; i < gifs.length; i++) {
    const path = fileFingerprint(new TextEncoder().encode(`https://articles.test/gif-${i}`));
    const saved = await getWebImage('guest:large-gifs', result.document.id, path);
    expect(saved?.type).toBe('image/gif'); expect(fileFingerprint(saved!.bytes)).toBe(fileFingerprint(gifs[i]));
  }
});

import { getWebVideo } from '../libs/reading/web-service.server';
import { ReadingWebError } from '../libs/reading/web-network.server';
it('relays bounded video ranges only for an owned snapshot member, and refreshes stale media URLs', async () => {
  const url = 'https://mp.weixin.qq.com/s/video-test';
  const html = `<html><body><h1 id="activity-name">Video example</h1><div id="js_content"><p>A complete article with sufficient text to exercise owned video playback and the source refresh workflow.</p><iframe class="video_iframe" data-mpvid="wxv_owned"></iframe></div><script>var data={video_id:'wxv_owned',mp_video_trans_info:[{url:'https://mpvideo.qpic.cn/clip.mp4?time=1'}]}</script></body></html>`;
  const bytes = new Uint8Array([0,1,2,3,4,5,6,7]); let sourceCount = 0, stale = false, unsafe = false;
  const fetcher = vi.fn(async (target: string, options: { range?: string; referer?: string; maxBytes: number }) => {
    if (target === url) { sourceCount++; return { url, bytes: new TextEncoder().encode(html), contentType: 'text/html' }; }
    if (stale) { stale = false; throw new ReadingWebError('access_restricted'); }
    expect(options.referer).toBe('https://mp.weixin.qq.com/'); expect(options.maxBytes).toBe(2 * 1024 * 1024);
    expect(options.range).toBe('bytes=2-5');
    return { url: target, bytes: bytes.slice(2,6), contentType: unsafe ? 'text/html' : 'video/mp4', contentRange: 'bytes 2-5/8', status: 206 };
  });
  const imported = await importWebPage('guest:video-owner', { url }, fetcher);
  const get = () => getWebVideo('guest:video-owner', imported.document.id, 'wxv_owned', 'bytes=2-5', undefined, fetcher);
  expect((await get()).bytes).toEqual(bytes.slice(2,6)); expect(sourceCount).toBe(2);
  await get(); expect(sourceCount).toBe(2);
  await expect(getWebVideo('guest:another', imported.document.id, 'wxv_owned', null, undefined, fetcher)).rejects.toThrow('not_found');
  await expect(getWebVideo('guest:video-owner', imported.document.id, 'wxv_missing', null, undefined, fetcher)).rejects.toThrow('not_found');
  await expect(getWebVideo('guest:video-owner', imported.document.id, 'wxv_owned', 'bytes=-1', undefined, fetcher)).rejects.toThrow('invalid_url');
  stale = true; await get(); expect(sourceCount).toBe(3);
  unsafe = true; await expect(get()).rejects.toThrow('unsupported_web');
  const large = new Uint8Array(2 * 1024 * 1024 + 16);
  const chunkFetcher = async (target: string, options: { range?: string; maxBytes: number }) => {
    if (target === url) return { url, bytes: new TextEncoder().encode(html), contentType: 'text/html' };
    const match = /^bytes=(\d+)-(\d+)$/.exec(options.range!)!;
    const from = Number(match[1]), to = Math.min(Number(match[2]), large.length - 1);
    return { url: target, bytes: large.slice(from, to + 1), contentType: 'video/mp4', status: 206, contentRange: `bytes ${from}-${to}/${large.length}` };
  };
  const firstChunk = await getWebVideo('guest:video-owner', imported.document.id, 'wxv_owned', 'bytes=0-', undefined, chunkFetcher);
  expect(firstChunk.bytes.length).toBe(2 * 1024 * 1024);
  const lastChunk = await getWebVideo('guest:video-owner', imported.document.id, 'wxv_owned', 'bytes=2097152-', undefined, chunkFetcher);
  expect(lastChunk.bytes.length).toBe(16); expect(lastChunk.contentRange).toBe(`bytes 2097152-${large.length - 1}/${large.length}`);
});

import { answerReadingQuestion } from '../libs/reading/answer.server';
it('answers only an owned saved manual card, never invents a fallback and refuses follow-ups', async () => {
  vi.stubEnv('LLM_API_KEY', 'test-only-key');
  try {
    const doc = await openReadingDocument('guest:ask', fingerprint, 'ask.txt', 'txt');
    const manual = { ...card(), mode: 'ask' as const, question: '', referenceAnswer: '' };
    const draft = await saveReadingDocument('guest:ask', doc.id, 0, { ...doc.state, cards: [manual] }); expect(draft.status).toBe('saved');
    const fetcher = vi.fn(async () => Response.json({ choices: [{ message: { content: 'A source-grounded answer.' } }] }));
    await expect(answerReadingQuestion('guest:other', doc.id, manual.id, undefined, fetcher)).rejects.toThrow('not_found');
    await expect(answerReadingQuestion('guest:ask', doc.id, manual.id, undefined, fetcher)).rejects.toThrow('invalid_question'); expect(fetcher).not.toHaveBeenCalled();
    const current = (await getReadingDocument('guest:ask', doc.id))!;
    await saveReadingDocument('guest:ask', doc.id, current.revision, { ...current.state, cards: [{ ...manual, question: 'What does the evidence show?' }] });
    await expect(answerReadingQuestion('guest:ask', doc.id, manual.id, undefined, async () => new Response('{}', { status: 500 }))).rejects.toThrow('answer_failed');
    expect(await answerReadingQuestion('guest:ask', doc.id, manual.id, undefined, fetcher)).toBe('A source-grounded answer.');
    vi.stubEnv('LLM_API_KEY', ''); vi.stubEnv('OPENAI_API_KEY', ''); await expect(answerReadingQuestion('guest:ask', doc.id, manual.id, undefined, fetcher)).rejects.toThrow('ai_unavailable');
    const answered = (await getReadingDocument('guest:ask', doc.id))!;
    await saveReadingDocument('guest:ask', doc.id, answered.revision, { ...answered.state, cards: [{ ...manual, question: 'Question?', referenceAnswer: 'Answered' }] });
    await expect(answerReadingQuestion('guest:ask', doc.id, manual.id, undefined, fetcher)).rejects.toThrow('already_answered');
  } finally { vi.unstubAllEnvs(); }
});

import { generateReadingQuestions } from '../libs/reading/questions.server';
it('keeps practice fallback questions and reference answers within the selected passage', async () => {
  vi.stubEnv('LLM_API_KEY', ''); vi.stubEnv('OPENAI_API_KEY', '');
  try {
    const source = 'A passage describing an argument and the evidence in that argument.';
    const result = await generateReadingQuestions(source, 3, 'deep');
    expect(result.provider).toBe('local-fallback'); expect(result.questions).toHaveLength(3);
    for (const item of result.questions) expect(item.referenceAnswer).toBe(source);
    expect(result.questions[2].question).not.toContain('已有的理解');
  } finally { vi.unstubAllEnvs(); }
});
