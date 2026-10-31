import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLocalReadingSnapshot, parseLocalReadingFile } from '../libs/reading/import-parser.client';
import { createReadingImportSnapshot } from '../libs/reading/imports';

vi.mock('@libs/database', () => ({}));
afterEach(() => vi.unstubAllGlobals());

describe('device-side file parsing', () => {
  it('parses local text without a network request and matches the server snapshot protocol', async () => {
    const fetch = vi.fn(() => { throw new Error('network forbidden'); });
    vi.stubGlobal('fetch', fetch);
    const file = new File(['A private local paragraph.'], 'notes.txt', { type: 'text/plain' });
    const parsed = await parseLocalReadingFile(file);
    expect(parsed.content.blocks[0].text).toBe('A private local paragraph.');
    const snapshot = await createLocalReadingSnapshot('a'.repeat(64), file, parsed);
    const server = createReadingImportSnapshot(snapshot.documentId, snapshot.source, parsed.content);
    expect(snapshot.snapshotId).toBe(server.snapshotId);
    expect(fetch).not.toHaveBeenCalled();
  });
  it('keeps fingerprints stable across renames and changes them when bytes change', async () => {
    const first = await parseLocalReadingFile(new File(['Private text'], 'first.txt'));
    const copy = await parseLocalReadingFile(new File(['Private text'], 'renamed.txt'));
    const changed = await parseLocalReadingFile(new File(['Changed text'], 'first.txt'));
    expect(first.fingerprint).toBe(copy.fingerprint);
    expect(first.fingerprint).not.toBe(changed.fingerprint);
  });
  it('preserves Markdown structure locally and rejects unsupported input', async () => {
    const parsed = await parseLocalReadingFile(new File(['# Heading\n\nLocal paragraph'], 'notes.md'));
    expect(parsed.content.blocks[0]).toMatchObject({ kind: 'heading', text: 'Heading' });
    await expect(parseLocalReadingFile(new File(['binary'], 'bad.exe'))).rejects.toThrow('unsupported_format');
  });
});
