import { readingStateSchema, type ReadingCard, type ReadingDocument, type ReadingState } from './session';
import { referenceFor, type ReadingImportSnapshot } from './import-model';
import type { SourceRange } from './source-highlight';

export type ReadingRelocation = {
  id: string; kind: 'card' | 'mark'; quote: string;
  status: 'matched' | 'ambiguous' | 'missing' | 'pdfReview';
  ranges?: SourceRange[];
};

/** Only exact, unique quotations move automatically. In particular, PDF
 * coordinates and repeated quotations are never carried to a changed file. */
export function previewReadingRelocation(document: ReadingDocument, snapshot: ReadingImportSnapshot, target: ReadingImportSnapshot): ReadingRelocation[] {
  if (snapshot.documentId !== document.id || snapshot.source.kind !== 'file' || snapshot.source.format !== document.format || snapshot.source.fingerprint !== document.fingerprint || document.import?.snapshotId !== snapshot.snapshotId || target.source.kind !== 'file' || target.source.format !== document.format) throw new Error('invalid_version_source');
  const targetPdf = target.source.format === 'pdf';
  const locate = (id: string, kind: ReadingRelocation['kind'], quote: string, sources?: SourceRange[]): ReadingRelocation => {
    const base = { id, kind, quote };
    if (document.format === 'pdf' || targetPdf) return { ...base, status: 'pdfReview' };
    const pieces = sources?.length ? sources.map(source => source.text) : [quote];
    if (sources?.length ? sources.some(source => !snapshot.content.blocks.some(block => block.paragraph === source.page && block.text.slice(source.start, source.end) === source.text)) : !snapshot.content.blocks.some(block => block.text.includes(quote))) return { ...base, status: 'missing' };
    const ranges: SourceRange[] = [];
    for (const piece of pieces) {
      if (!piece.trim()) return { ...base, status: 'missing' };
      const matches: SourceRange[] = [];
      for (const block of target.content.blocks) {
        if (!block.paragraph || block.kind === 'image' || block.kind === 'video') continue;
        let start = block.text.indexOf(piece);
        while (start !== -1) {
          matches.push({ page: block.paragraph, start, end: start + piece.length, text: piece });
          if (matches.length > 1) return { ...base, status: 'ambiguous' };
          start = block.text.indexOf(piece, start + 1);
        }
      }
      if (!matches.length) return { ...base, status: 'missing' };
      ranges.push(matches[0]);
    }
    return { ...base, status: 'matched', ranges };
  };
  return [
    ...document.state.cards.map(card => locate(card.id, 'card', card.sourceText, card.sourceRanges)),
    ...(document.state.marks || []).map(mark => locate(mark.id, 'mark', mark.sourceText, mark.sourceRanges)),
  ];
}

export function migrateReadingVersion(source: ReadingDocument, sourceSnapshot: ReadingImportSnapshot, target: ReadingDocument, targetSnapshot: ReadingImportSnapshot, selectedIds: string[]): ReadingState {
  if (source.id === target.id || source.fingerprint === target.fingerprint || source.format !== target.format || target.id !== targetSnapshot.documentId || target.import?.snapshotId !== targetSnapshot.snapshotId || targetSnapshot.source.fingerprint !== target.fingerprint) throw new Error('invalid_version_target');
  const preview = previewReadingRelocation(source, sourceSnapshot, targetSnapshot);
  const selected = new Set(selectedIds);
  if (selected.size !== selectedIds.length || selectedIds.some(id => !preview.some(item => `${item.kind}:${item.id}` === id && item.status === 'matched'))) throw new Error('invalid_relocation');
  const find = (id: string, kind: ReadingRelocation['kind']) => preview.find(item => item.id === id && item.kind === kind && selected.has(`${kind}:${id}`));
  const cards: ReadingCard[] = source.state.cards.flatMap(card => {
    const moved = find(card.id, 'card');
    if (!moved?.ranges?.length) return [];
    const page = moved.ranges[0].page;
    const reference = referenceFor(targetSnapshot.snapshotId, target.format, targetSnapshot.content, page, 0);
    if (!reference) throw new Error('invalid_relocation');
    return [{ ...card, id: crypto.randomUUID(), sourceReference: reference, sourceRanges: moved.ranges, page, top: 0 }];
  });
  const marks = (source.state.marks || []).flatMap(mark => {
    const moved = find(mark.id, 'mark');
    return moved?.ranges?.length ? [{ ...mark, id: crypto.randomUUID(), page: moved.ranges[0].page, sourceRanges: moved.ranges }] : [];
  });
  return readingStateSchema.parse({
    ...target.state, syncMode: 'local',
    identity: {
      documentId: source.state.identity?.documentId || source.id,
      contentVersionId: target.state.identity?.contentVersionId || crypto.randomUUID(),
      previousRecordId: source.id,
    },
    cards: [...target.state.cards, ...cards], marks: [...(target.state.marks || []), ...marks],
  });
}
