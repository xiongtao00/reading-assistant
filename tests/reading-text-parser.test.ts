import { describe, expect, it } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { parseReadableDocument, parseReadableEpub } from '../libs/reading/text-parser';
import { readingFormat } from '../config/reading';

const bytes = (text: string) => new TextEncoder().encode(text);
function epub(chapters: Record<string, string | Uint8Array> = {}) {
  return zipSync(Object.fromEntries(Object.entries({
    'mimetype': 'application/epub+zip',
    'META-INF/container.xml': '<container><rootfiles><rootfile full-path="OPS/book.opf"/></rootfiles></container>',
    'OPS/book.opf': '<package><metadata><dc:title xmlns:dc="urn:dc">测试 &amp; 阅读</dc:title></metadata><manifest><item id="a" href="first.xhtml" media-type="application/xhtml+xml"/><item id="b" href="parts/second.xhtml" media-type="application/xhtml+xml"/><item id="nav" href="nav.xhtml" properties="nav" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="nav"/><itemref idref="a"/><itemref idref="b"/></spine></package>',
    // ZIP order deliberately differs from spine order.
    'OPS/parts/second.xhtml': '<html><body><h1>第二章</h1><p>中文没有空格，也必须保留。接下来继续阅读。</p></body></html>',
    'OPS/first.xhtml': '<html><head><title>不要正文标题</title></head><body><h1>第一章</h1><p>短句。</p><p>Fish &amp; chips &#x4e2d; &#25991;.</p><p>Line<br/>two</p><script>danger()</script><style>hide</style><nav>目录不应出现</nav></body></html>',
    'OPS/nav.xhtml': '<html><body><p>导航信息</p></body></html>',
    ...chapters,
  }).map(([name, text]) => [name, typeof text === 'string' ? strToU8(text) : text])));
}
describe('readable document parsing', () => {
  it('recognizes all supported extensions case-insensitively', () => {
    expect(['a.PDF','a.EPUB','a.MD','a.markdown','a.TXT'].map(readingFormat)).toEqual(['pdf','epub','markdown','markdown','txt']);
    expect(readingFormat('a.docx')).toBe('docx'); expect(readingFormat('a.doc')).toBeNull();
  });
  it('reads EPUB spine order, entities, short Chinese paragraphs and chapter locations', () => {
    const result = parseReadableEpub(epub(), 'fallback');
    expect(result.title).toBe('测试 & 阅读');
    expect(result.blocks.map(block => block.text)).toEqual(['第一章', '短句。', 'Fish & chips 中 文.', 'Line two', '第二章', '中文没有空格，也必须保留。接下来继续阅读。']);
    expect(result.blocks[1]).toMatchObject({ id: 'p-2', href: 'OPS/first.xhtml', chapter: '第一章' });
    expect(result.blocks[5].href).toBe('OPS/parts/second.xhtml');
    expect(parseReadableEpub(epub(), 'fallback').blocks).toEqual(result.blocks);
  });
  it('preserves EPUB row locators while retaining table cells and spans', () => {
    const result = parseReadableEpub(epub({ 'OPS/first.xhtml': '<html><body><h1>Table</h1><table><tbody><tr><th colspan="2">Header</th></tr><tr><td rowspan="2">A</td><td>B</td></tr><tr><td>C</td></tr></tbody></table><p>After table</p></body></html>' }), 'table');
    expect(result.blocks.slice(0, 5).map(block => [block.id, block.text])).toEqual([['p-1','Table'],['p-2','Header'],['p-3','AB'],['p-4','C'],['p-5','After table']]);
    expect(result.blocks[1].table?.cells).toEqual([{ text: 'Header', header: true, colSpan: 2, rowSpan: 1 }]);
    expect(result.blocks[2].table?.cells[0]).toMatchObject({ text: 'A', rowSpan: 2 });
    expect(result.blocks[1].table?.id).toBe(result.blocks[3].table?.id);
  });
  it('rejects corrupt, missing chapters, path traversal and empty EPUBs', () => {
    expect(() => parseReadableEpub(bytes('broken'), 'bad')).toThrow('invalid_file');
    expect(() => parseReadableEpub(epub({ 'OPS/book.opf': '<package><manifest><item id="x" href="../../outside.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="x"/></spine></package>' }), 'bad')).toThrow('invalid_file');
    expect(() => parseReadableEpub(epub({ 'OPS/book.opf': '<package><manifest><item id="x" href="missing.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="x"/></spine></package>' }), 'bad')).toThrow('invalid_file');
    expect(() => parseReadableEpub(epub({ 'OPS/first.xhtml': '<html><body></body></html>', 'OPS/parts/second.xhtml': '<html><body><script>bad</script></body></html>' }), 'bad')).toThrow('no_text');
  });
  it('rejects excessive declared ZIP expansion before decompression', () => {
    const archive = epub();
    const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
    for (let offset = 0; offset < archive.length - 28; offset++) {
      if (view.getUint32(offset, true) === 0x02014b50) { view.setUint32(offset + 24, 101 * 1024 * 1024, true); break; }
    }
    expect(() => parseReadableEpub(archive, 'large')).toThrow('text_too_large');
  });
  it('preserves Markdown block structure, code and reference links, excluding raw HTML', () => {
    const result = parseReadableDocument(bytes('# Title\n\nA **bold** [link][ref].\n\n- First\n- Second\n\n> Quote\n\n```js\nconst a = 1;\n```\n\n<script>bad()</script>\n\n[ref]: https://example.com'), 'markdown', 'notes');
    expect(result.blocks).toHaveLength(5);
    expect(result.blocks[0]).toMatchObject({ kind: 'heading', level: 1, text: 'Title' });
    expect(result.blocks[1].text).toBe('A bold link.');
    expect(result.blocks[1].markdown).toContain('[ref]: https://example.com');
    expect(result.blocks[2].text).toBe('First\nSecond');
    expect(result.blocks[4].text).toBe('const a = 1;');
    expect(result.blocks.some(block => block.text.includes('bad()'))).toBe(false);
  });
  it('keeps TXT line breaks, BOM and UTF-16 text without treating markup as HTML', () => {
    const result = parseReadableDocument(bytes('\ufeff第一行\r\n第二行\r\n\r\n<script>literal</script>'), 'txt', 'text');
    expect(result.blocks.map(block => block.text)).toEqual(['第一行\n第二行','<script>literal</script>']);
    const utf16 = new Uint8Array([0xff,0xfe,0x2d,0x4e,0x87,0x65]);
    expect(parseReadableDocument(utf16, 'txt', 'text').blocks[0].text).toBe('中文');
  });
  it('decodes GBK/GB2312 Chinese and GB18030 supplementary characters without changing UTF-8', () => {
    const encoded = Buffer.from('cfb8cbb5babad7d6a3bad6d0cec4d4c4b6c1a1a395328236', 'hex');
    expect(parseReadableDocument(encoded, 'txt', 'Chinese').blocks[0].text).toBe('细说汉字：中文阅读。𠀀');
    expect(parseReadableDocument(bytes('UTF-8 优先 😀'), 'txt', 'Unicode').blocks[0].text).toBe('UTF-8 优先 😀');
  });
  it('extracts EPUB local and SVG-wrapped images without changing existing text paragraph IDs', () => {
    const png = new Uint8Array([137,80,78,71,13,10,26,10]);
    const content = parseReadableEpub(epub({
      'OPS/first.xhtml': '<html><body><h1>第一章</h1><svg><image xlink:href="images/cover.png"/></svg><p>短句。<img src="images/cover.png" alt="插图" width="400" height="200"/></p><p>最后一段。</p><img src="https://example.invalid/tracker.png"/></body></html>',
      'OPS/images/cover.png': png,
    }), 'book');
    expect(content.blocks.filter(block => block.kind === 'image')).toHaveLength(2);
    expect(content.assets?.['OPS/images/cover.png']).toEqual({ type: 'image/png', bytes: png });
    expect(content.blocks.filter(block => block.paragraph).slice(0, 3).map(block => [block.id, block.text])).toEqual([['p-1','第一章'],['p-2','短句。'],['p-3','最后一段。']]);
  });
  it('keeps image-only Markdown, reference image sources and text paragraph IDs', () => {
    const content = parseReadableDocument(bytes('![](diagram.png)\n\nFirst text\n\n![说明][picture]\n\n[picture]: images/example.png'), 'markdown', 'images');
    expect(content.blocks[0]).toMatchObject({ kind: 'image', id: 'image-1' });
    expect(content.blocks[1]).toMatchObject({ text: 'First text', paragraph: 1, id: 'p-1' });
    expect(content.imageSources).toEqual(['diagram.png', 'images/example.png']);
  });
  it('rejects empty, binary, invalid encoding and excessive text', () => {
    expect(() => parseReadableDocument(bytes('  \n\n'), 'txt', 'empty')).toThrow('no_text');
    expect(() => parseReadableDocument(new Uint8Array([0xc3,0x28]), 'txt', 'bad')).toThrow('unsupported_encoding');
    expect(() => parseReadableDocument(bytes('a\0b'), 'txt', 'bad')).toThrow('unsupported_encoding');
    expect(() => parseReadableDocument(bytes('a'.repeat(2_000_001)), 'txt', 'large')).toThrow('text_too_large');
  });
});
