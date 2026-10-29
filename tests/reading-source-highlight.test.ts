import { expect, it } from 'vitest';
import { locateSourceText } from '../libs/reading/source-highlight';
import { readingCardSchema } from '../libs/reading/session';
it('prefers precise offsets for repeated text and falls back for legacy whitespace', () => {
  expect(locateSourceText('again and again', { page: 1, start: 10, end: 15, text: 'again' })).toEqual({ start: 10, end: 15 });
  expect(locateSourceText('A careful\n  reader', { page: 1, text: 'A careful reader' })).toEqual({ start: 0, end: 18 });
  expect(locateSourceText('other content', { page: 1, text: 'missing' })).toBeUndefined();
  expect(locateSourceText('other content', { page: 1, text: ' ' })).toBeUndefined();
});
it('validates bounded source ranges on persisted cards', () => {
  const schema = readingCardSchema.shape.sourceRanges;
  expect(schema.parse([{ page: 1, start: 2, end: 7, text: 'again' }])).toHaveLength(1);
  expect(schema.safeParse([{ page: 1, start: 7, end: 2, text: 'again' }]).success).toBe(false);
  expect(schema.parse(undefined)).toBeUndefined();
});
