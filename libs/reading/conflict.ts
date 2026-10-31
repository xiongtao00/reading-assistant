import { readingStateSchema, type ReadingDocument, type ReadingState } from './session';

/** An explicit keep-both resolution. Deletions are not inferred from absence;
 * conflicting edits retain distinct IDs and the device's position/settings. */
export function combineReadingConflict(local: ReadingDocument, remote: ReadingDocument, deletedIds: readonly string[] = []): ReadingState {
  if (local.id !== remote.id || local.fingerprint !== remote.fingerprint || local.format !== remote.format ||
      (remote.import && local.import?.snapshotId !== remote.import.snapshotId) || !Number.isSafeInteger(remote.revision) || remote.revision < local.revision) throw new Error('incompatible_document');
  const localState = readingStateSchema.parse(local.state);
  const remoteState = readingStateSchema.parse(remote.state);
  if (localState.identity && remoteState.identity && JSON.stringify(localState.identity) !== JSON.stringify(remoteState.identity)) throw new Error('incompatible_document');
  if ([...localState.cards, ...remoteState.cards].some(card => card.sourceReference && card.sourceReference.snapshotId !== local.import?.snapshotId)) throw new Error('incompatible_reference');
  function combine<T extends { id: string }>(kind: 'card' | 'mark', ours: T[], theirs: T[]): T[] {
    const deleted = new Set(deletedIds.filter(id => id.startsWith(`${kind}:`)).map(id => id.slice(kind.length + 1)));
    const result = new Map(theirs.filter(value => !deleted.has(value.id)).map(value => [value.id, value]));
    for (const value of ours) {
      if (deleted.has(value.id)) continue;
      const other = result.get(value.id);
      if (!other || JSON.stringify(other) === JSON.stringify(value)) result.set(value.id, value);
      else {
        const id = crypto.randomUUID();
        result.set(id, { ...value, id });
      }
    }
    return [...result.values()];
  }
  return readingStateSchema.parse({
    ...localState,
    ...(remoteState.identity ? { identity: remoteState.identity } : {}),
    cards: combine('card', localState.cards, remoteState.cards),
    marks: combine('mark', localState.marks || [], remoteState.marks || []),
  });
}
