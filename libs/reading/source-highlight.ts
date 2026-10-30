export type SourceRange = { page: number; start: number; end: number; text: string };
export type SourceHighlight = { mode?: 'ask'; page: number; text: string; start?: number; end?: number };

/** Offsets disambiguate repeated passages. Older cards fall back to normalized text matching. */
export function locateSourceText(text: string, source: SourceHighlight): { start: number; end: number } | undefined {
  if (!source.text.trim()) return;
  if (source.start !== undefined && source.end !== undefined && text.slice(source.start, source.end) === source.text) return { start: source.start, end: source.end };
  const exact = text.indexOf(source.text);
  if (exact >= 0) return { start: exact, end: exact + source.text.length };
  const positions: number[] = [], compact: string[] = [];
  for (let i = 0; i < text.length; i++) if (!/\s/.test(text[i])) { compact.push(text[i]); positions.push(i); }
  const needle = source.text.replace(/\s/g, ''); if (!needle) return;
  const index = compact.join('').indexOf(needle);
  if (index >= 0) return { start: positions[index], end: positions[index + needle.length - 1] + 1 };
}
