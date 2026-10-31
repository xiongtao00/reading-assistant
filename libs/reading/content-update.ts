import { readingStateSchema, sourceRangesSchema, type ReadingCard, type ReadingDocument, type ReadingState } from './session';
import { z } from 'zod';
import { referenceFor, type ReadingImportSnapshot } from './import-model';
import type { SourceRange } from './source-highlight';

export type ReadingRelocation = {
  id: string; kind: 'card' | 'mark'; quote: string;
  question?: string;
  status: 'matched' | 'ambiguous' | 'missing' | 'pdfReview';
  ranges?: SourceRange[];
  method?: 'exact' | 'context';
};

export const manualRelocationSchema = z.object({
  id: z.string().max(50), quote: z.string().min(1).max(20000),
  page: z.number().int().min(1).max(100000), top: z.number().finite().min(0).max(100000),
  ranges: sourceRangesSchema.min(1),
}).strict();
export type ReadingManualRelocation = z.infer<typeof manualRelocationSchema>;
const compact = (text: string) => text.replace(/\s/g, '');
const orderedRanges = (ranges: SourceRange[]) => ranges.every((range, index) => !index || range.page > ranges[index - 1].page || range.page === ranges[index - 1].page && range.start >= ranges[index - 1].end);

/** Require a substantial, unique context advantage; document order alone never
 * disambiguates repetitions. Changed quotations need an explicit new selection. */
function contextualMatch(snapshot: ReadingImportSnapshot, target: ReadingImportSnapshot, source: SourceRange, matches: SourceRange[]) {
  const old = snapshot.content.blocks.find(block => block.paragraph === source.page)?.text;
  if (!old) return;
  const before = old.slice(Math.max(0, source.start - 48), source.start), after = old.slice(source.end, source.end + 48);
  const ranked = matches.map(range => {
    const text = target.content.blocks.find(block => block.paragraph === range.page)!.text;
    let left = 0, right = 0;
    while (left < before.length && range.start > left && before[before.length - left - 1] === text[range.start - left - 1]) left++;
    while (right < after.length && after[right] === text[range.end + right]) right++;
    return { range, score: compact(before.slice(before.length - left) + after.slice(0, right)).length };
  }).sort((a, b) => b.score - a.score);
  return ranked[0]?.score >= 16 && ranked[0].score - (ranked[1]?.score || 0) >= 8 ? ranked[0].range : undefined;
}

export function previewReadingRelocation(document: ReadingDocument, snapshot: ReadingImportSnapshot, target: ReadingImportSnapshot): ReadingRelocation[] {
  if (snapshot.documentId !== document.id || snapshot.source.kind !== 'file' || snapshot.source.format !== document.format || snapshot.source.fingerprint !== document.fingerprint || document.import?.snapshotId !== snapshot.snapshotId || target.source.kind !== 'file' || target.source.format !== document.format) throw new Error('invalid_version_source');
  const targetPdf = target.source.format === 'pdf';
  const locate = (id: string, kind: ReadingRelocation['kind'], quote: string, page: number, sources?: SourceRange[]): ReadingRelocation => {
    const base = { id, kind, quote };
    if (document.format === 'pdf' || targetPdf) return { ...base, status: 'pdfReview' };
    const pieces = sources?.length ? sources.map(source => source.text) : [quote];
    if (sources?.length ? sources.some(source => !snapshot.content.blocks.some(block => block.paragraph === source.page && block.text.slice(source.start, source.end) === source.text)) : !snapshot.content.blocks.some(block => block.text.includes(quote))) return { ...base, status: 'missing' };
    const ranges: SourceRange[] = [];
    let method: 'exact' | 'context' = 'exact';
    for (const [index, piece] of pieces.entries()) {
      if (!piece.trim()) return { ...base, status: 'missing' };
      const matches: SourceRange[] = [];
      for (const block of target.content.blocks) {
        if (!block.paragraph || block.kind === 'image' || block.kind === 'video') continue;
        let start = block.text.indexOf(piece);
        while (start !== -1) {
          matches.push({ page: block.paragraph, start, end: start + piece.length, text: piece });
          if (matches.length > 1000) return { ...base, status: 'ambiguous' };
          start = block.text.indexOf(piece, start + 1);
        }
      }
      if (!matches.length) return { ...base, status: 'missing' };
      if (matches.length === 1) ranges.push(matches[0]);
      else {
        let source = sources?.[index];
        if (!source) {
          const old = snapshot.content.blocks.find(block => block.paragraph === page)?.text;
          const start = old?.indexOf(piece) ?? -1;
          if (old && start >= 0 && old.indexOf(piece, start + 1) < 0) source = { page, start, end: start + piece.length, text: piece };
        }
        const matched = source && contextualMatch(snapshot, target, source, matches);
        if (!matched) return { ...base, status: 'ambiguous' };
        method = 'context'; ranges.push(matched);
      }
    }
    return orderedRanges(ranges) ? { ...base, status: 'matched', method, ranges } : { ...base, status: 'ambiguous' };
  };
  return [
    ...document.state.cards.map(card => ({ ...locate(card.id, 'card', card.sourceText, card.page, card.sourceRanges), question: card.question })),
    ...(document.state.marks || []).map(mark => locate(mark.id, 'mark', mark.sourceText, mark.page, mark.sourceRanges)),
  ];
}

export function validateManualRelocation(snapshot: ReadingImportSnapshot, input: ReadingManualRelocation): ReadingManualRelocation {
  const value = manualRelocationSchema.parse(input);
  const pdf = snapshot.source.kind === 'file' && snapshot.source.format === 'pdf';
  if (!compact(value.quote) || !orderedRanges(value.ranges) || value.page !== value.ranges[0].page || compact(value.quote) !== compact(value.ranges.map(range => range.text).join(''))) throw new Error('invalid_relocation');
  for (const range of value.ranges) {
    if (!range.text.trim() || range.end - range.start !== range.text.length) throw new Error('invalid_relocation');
    if (pdf) {
      const text = snapshot.content.blocks.filter(block => block.page === range.page).map(block => block.text).join(' ');
      if (!compact(text).includes(compact(range.text))) throw new Error('invalid_relocation');
    } else if (!snapshot.content.blocks.some(block => block.paragraph === range.page && block.text.slice(range.start, range.end) === range.text)) throw new Error('invalid_relocation');
  }
  return value;
}

export function migrateReadingVersion(source: ReadingDocument, sourceSnapshot: ReadingImportSnapshot, target: ReadingDocument, targetSnapshot: ReadingImportSnapshot, selectedIds: string[], manual: ReadingManualRelocation[] = []): ReadingState {
  if (source.id === target.id || source.fingerprint === target.fingerprint || source.format !== target.format || target.id !== targetSnapshot.documentId || target.import?.snapshotId !== targetSnapshot.snapshotId || targetSnapshot.source.fingerprint !== target.fingerprint) throw new Error('invalid_version_target');
  const preview = previewReadingRelocation(source, sourceSnapshot, targetSnapshot);
  const reviewed = new Map<string, ReadingManualRelocation>();
  for (const item of manual) {
    if (reviewed.has(item.id) || !preview.some(result => `${result.kind}:${result.id}` === item.id)) throw new Error('invalid_relocation');
    reviewed.set(item.id, validateManualRelocation(targetSnapshot, item));
  }
  const selected = new Set(selectedIds);
  if (selected.size !== selectedIds.length || selectedIds.some(id => !reviewed.has(id) && !preview.some(item => `${item.kind}:${item.id}` === id && item.status === 'matched'))) throw new Error('invalid_relocation');
  const find = (id: string, kind: ReadingRelocation['kind']) => {
    const key = `${kind}:${id}`;
    if (!selected.has(key)) return;
    const manual = reviewed.get(key);
    const match = preview.find(item => item.id === id && item.kind === kind);
    return manual ? { ...manual, method: 'manual' as const } : match && { quote: match.quote, page: match.ranges?.[0]?.page || 1, top: 0, ranges: match.ranges, method: match.method || 'exact' as const };
  };
  const provenance = (id: string, sourceText: string, method: 'exact' | 'context' | 'manual') => ({ recordId: source.id, snapshotId: sourceSnapshot.snapshotId, resultId: id, sourceText, method });
  const cards: ReadingCard[] = source.state.cards.flatMap(card => {
    const moved = find(card.id, 'card');
    if (!moved?.ranges?.length) return [];
    const page = moved.ranges[0].page;
    const reference = referenceFor(targetSnapshot.snapshotId, target.format, targetSnapshot.content, page, moved.top);
    if (!reference) throw new Error('invalid_relocation');
    return [{ ...card, id: crypto.randomUUID(), sourceText: moved.quote, sourceReference: reference, sourceRanges: moved.ranges, relocatedFrom: provenance(card.id, card.sourceText, moved.method), page, top: moved.top }];
  });
  const marks = (source.state.marks || []).flatMap(mark => {
    const moved = find(mark.id, 'mark');
    return moved?.ranges?.length ? [{ ...mark, id: crypto.randomUUID(), sourceText: moved.quote, page: moved.ranges[0].page, sourceRanges: moved.ranges, relocatedFrom: provenance(mark.id, mark.sourceText, moved.method) }] : [];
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
