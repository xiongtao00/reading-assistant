import { describe, expect, it } from 'vitest';
import { combineReadingConflict } from '../libs/reading/conflict';
import { emptyReadingState, type ReadingCard, type ReadingDocument } from '../libs/reading/session';
const card = (question = 'Question'): ReadingCard => ({
  id: 'ac99099f-a865-4f33-906f-a24f589671d2', createdAt: '2026-10-31T00:00:00.000Z', question,
  answer: '', referenceAnswer: '', sourceText: 'original', page: 1, top: 0,
  submitted: false, showReference: false, favorite: false, closed: false,
});
const document = (): ReadingDocument => ({ id: 'doc', fingerprint: 'hash', title: 'Book', format: 'txt', revision: 2, state: { ...emptyReadingState(), syncMode: 'progress' } });
describe('explicit keep-both conflict resolution', () => {
  it('keeps conflicting card edits under separate IDs and retains local settings', () => {
    const local = document(), remote = document();
    local.state.cards = [card('Local question')]; local.state.currentPage = 4; local.state.scale = 1.5;
    remote.state.cards = [card('Remote question')]; remote.revision = 3;
    const combined = combineReadingConflict(local, remote);
    expect(combined.cards.map(value => value.question)).toEqual(['Remote question', 'Local question']);
    expect(new Set(combined.cards.map(value => value.id)).size).toBe(2);
    expect(combined).toMatchObject({ currentPage: 4, scale: 1.5, syncMode: 'progress' });
    expect(local.state.cards).toEqual([card('Local question')]);
  });
  it('deduplicates unchanged cards and retains marks from both devices', () => {
    const local = document(), remote = document();
    local.state.cards = [card()]; remote.state.cards = [card()];
    local.state.marks = [{ id: crypto.randomUUID(), sourceText: 'Local', page: 1 }];
    remote.state.marks = [{ id: crypto.randomUUID(), sourceText: 'Remote', page: 2 }];
    const result = combineReadingConflict(local, remote);
    expect(result.cards).toHaveLength(1); expect(result.marks).toHaveLength(2);
  });
  it('honors explicit remote deletion markers instead of resurrecting old objects', () => {
    const local = document(), remote = document();
    local.state.cards = [card('stale local copy')];
    remote.state.cards = [];
    const result = combineReadingConflict(local, remote, [`card:${card().id}`]);
    expect(result.cards).toEqual([]);
  });
  it('refuses cross-document, changed-content and backwards-revision merges', () => {
    for (const patch of [{ id: 'other' }, { fingerprint: 'other' }, { format: 'pdf' as const }, { revision: 1 }, { revision: NaN }, { import: { snapshotId: 'a'.repeat(64), modelVersion: 1 as const, parser: { id: 'test', version: '1' } } }]) {
      expect(() => combineReadingConflict(document(), { ...document(), ...patch })).toThrow('incompatible_document');
    }
  });
});
