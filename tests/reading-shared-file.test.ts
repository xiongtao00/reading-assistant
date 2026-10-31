import { describe, expect, it } from 'vitest';
import { parseReadingSharedFile as parse } from '@libs/reading/shared-input';

describe('native shared file contract', () => {
  it.each([
    ['file:///tmp/book.pdf', '../book.pdf'],
    ['file://remote/tmp/book.pdf', 'book.pdf'],
    ['file:///tmp/book.pdf?query=1', 'book.pdf'],
    ['file:///tmp/script.js', 'script.js'],
    ['file:///tmp/book.pdf', 'book\u0000.pdf'],
  ])('rejects invalid local file/name %s %s', (file, name) => {
    const query = new URLSearchParams({ file, name });
    expect(parse(`readingassistant://share/?${query}`)).toBeNull();
  });
  it('rejects duplicate file parameters', () => {
    const query = new URLSearchParams({ file: 'file:///tmp/book.pdf', name: 'book.pdf' });
    query.append('file', 'file:///tmp/other.pdf');
    expect(parse(`readingassistant://share/?${query}`)).toBeNull();
  });
  it('accepts only the reader share scheme and local file payload', () => {
    expect(parse('readingassistant://share/?file=file%3A%2F%2F%2Ftmp%2Fbook.pdf&name=book.pdf')).toEqual({ url: 'file:///tmp/book.pdf', name: 'book.pdf' });
    expect(parse('readingassistant://share/?file=https%3A%2F%2Fevil.example%2Fbook.pdf')).toBeNull();
    expect(parse('readingassistant://auth/callback?file=file%3A%2F%2F%2Ftmp%2Fbook.pdf')).toBeNull();
  });
});
