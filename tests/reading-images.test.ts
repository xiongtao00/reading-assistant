import { describe, expect, it } from 'vitest';
import { readingImageSource, resolveReadingImagePath } from '../libs/reading/images';
describe('reading image sources', () => {
  it('resolves imported relative images and encoded filenames without filesystem access', () => {
    expect(resolveReadingImagePath('book/chapters/intro.md', '../images/%E4%B8%AD%E6%96%87.png#figure')).toBe('book/images/中文.png');
    expect(readingImageSource('../images/a.png', { 'book/images/a.png': 'blob:owned' }, 'book/chapters/intro.md')).toBe('blob:owned');
    expect(readingImageSource('epub-asset:OPS/a.png', { 'OPS/a.png': 'blob:epub' })).toBe('blob:epub');
  });
  it('accepts web and inline raster images but rejects active, unowned and filesystem sources', () => {
    expect(readingImageSource('https://example.com/image.png', {})).toBe('https://example.com/image.png');
    expect(readingImageSource('data:image/png;base64,aGVsbG8=', {})).toBe('data:image/png;base64,aGVsbG8=');
    for (const src of ['javascript:alert(1)', 'file:///etc/passwd', 'blob:unowned', 'data:text/html;base64,aGVsbG8=', 'https://user:password@example.com/a.png', '//example.com/a.png', '../../outside.png']) expect(readingImageSource(src, {})).toBeUndefined();
  });
});
