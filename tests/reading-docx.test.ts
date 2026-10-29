import { describe, expect, it } from 'vitest';
import { unzipSync, zipSync, strToU8, strFromU8 } from 'fflate';
import { parseReadableDocument } from '../libs/reading/text-parser';
import { readingDocx, docxPicture, docxDrawing } from './e2e/fixtures/reading-docx';
import { readingFormat } from '../config/reading';
const parse = (bytes = readingDocx()) => parseReadableDocument(bytes, 'docx', 'fallback');
function edited(edit: (files: Record<string, Uint8Array>) => void) { const files = unzipSync(readingDocx()); edit(files); return Buffer.from(zipSync(files)); }
describe('DOCX normalized import', () => {
  it('reads body order, headings, Chinese, lists, breaks, embedded images and stable IDs', () => {
    const content = parse();
    expect(readingFormat('BOOK.DOCX')).toBe('docx'); expect(readingFormat('old.doc')).toBeNull();
    expect(content.title).toBe('DOCX reading');
    expect(content.blocks[0]).toMatchObject({ kind: 'heading', level: 1, id: 'p-1', paragraph: 1 });
    expect(content.blocks[2]).toMatchObject({ kind: 'image', id: 'image-1', image: { src: 'reading-asset:word/media/diagram.png', width: 192, height: 96 } });
    expect(content.blocks[3].text).toBe('• 列出证据');
    expect(content.blocks[4].text).toBe('第一行\n第二行\t制表符之后');
    expect(content.assets!['word/media/diagram.png'].bytes).toEqual(new Uint8Array(docxPicture));
    expect(parse().blocks).toEqual(content.blocks);
  });
  it('retains table cells, header, col/row spans and images inside cells without shifting following locators', () => {
    const content = parse(), rows = content.blocks.filter(block => block.table);
    expect(rows).toHaveLength(3);
    expect(rows[0].table!.cells[0]).toMatchObject({ header: true, colSpan: 2 });
    expect(rows[1].table!.cells[0]).toMatchObject({ text: '主动回忆', rowSpan: 2 });
    expect(rows[1].table!.cells[1].images).toHaveLength(1);
    expect(rows[2].table!.cells).toHaveLength(1);
    expect(content.blocks.find(block => block.text.startsWith('第 1 个复习'))).toMatchObject({ id: 'p-8', paragraph: 8 });
  });
  it('supports root-relative relationship targets for embedded images', () => {
    const result = parse(edited(files => {
      files['word/_rels/document.xml.rels'] = strToU8(strFromU8(files['word/_rels/document.xml.rels']).replace('Target="media/diagram.png"', 'Target="/word/media/diagram.png"'));
    }));
    expect(Object.keys(result.assets!)).toEqual(['word/media/diagram.png']);
  });
  it('does not fetch linked images, external relationships, embedded objects, deleted or hidden text', () => {
    const bytes = edited(files => {
      files['word/_rels/document.xml.rels'] = strToU8(strFromU8(files['word/_rels/document.xml.rels']).replace('Target="media/diagram.png"', 'Target="https://example.invalid/tracker.png" TargetMode="External"'));
      files['word/document.xml'] = strToU8(strFromU8(files['word/document.xml']).replace('<w:body>', '<w:body><w:del><w:p><w:r><w:t>DELETED</w:t></w:r></w:p></w:del><w:p><w:r><w:rPr><w:vanish/></w:rPr><w:t>HIDDEN</w:t></w:r><w:object><w:t>OBJECT</w:t></w:object><w:r><w:instrText>FIELD CODE</w:instrText></w:r></w:p>'));
    });
    const result = parse(bytes);
    expect(result.assets).toEqual({}); expect(result.blocks.some(block => block.kind === 'image')).toBe(false);
    expect(result.blocks.map(block => block.text).join('')).not.toMatch(/DELETED|HIDDEN|OBJECT|FIELD CODE/);
  });
  it('preserves image-only documents and sequential numbered lists', () => {
    expect(parse(readingDocx('image', `<w:p>${docxDrawing}</w:p>`)).blocks[0].kind).toBe('image');
    const bytes = edited(files => {
      files['word/numbering.xml'] = strToU8(strFromU8(files['word/numbering.xml']).replace('w:val="bullet"', 'w:val="decimal"'));
      const doc = strFromU8(files['word/document.xml']); const list = /<w:p><w:pPr><w:numPr>.*?<\/w:p>/.exec(doc)![0];
      files['word/document.xml'] = strToU8(doc.replace(list, list + list));
    });
    expect(parse(bytes).blocks.filter(block => /列出证据/.test(block.text)).map(block => block.text)).toEqual(['1. 列出证据', '2. 列出证据']);
  });
  it('inherits numbering from paragraph styles used by Word and independent producers', () => {
    const bytes = edited(files => {
      files['word/styles.xml'] = strToU8(strFromU8(files['word/styles.xml']).replace('</w:styles>', '<w:style w:styleId="ListNumber"><w:pPr><w:numPr><w:numId w:val="1"/></w:numPr></w:pPr></w:style></w:styles>'));
      files['word/numbering.xml'] = strToU8(strFromU8(files['word/numbering.xml']).replace('w:val="bullet"', 'w:val="decimal"'));
      files['word/document.xml'] = strToU8(strFromU8(files['word/document.xml']).replace('<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>', '<w:pStyle w:val="ListNumber"/>'));
    });
    expect(parse(bytes).blocks.find(block => block.text.includes('列出证据'))?.text).toBe('1. 列出证据');
  });
  it('rejects corrupt, empty, wrong packages and DTDs without affecting other formats', () => {
    expect(() => parse(Buffer.from('not a zip'))).toThrow('invalid_file');
    expect(() => parse(readingDocx('empty', '<w:p/>'))).toThrow('no_text');
    expect(() => parse(edited(files => { delete files['word/document.xml']; }))).toThrow('invalid_file');
    expect(() => parse(edited(files => { files['word/document.xml'] = strToU8('<!DOCTYPE x SYSTEM "file:///etc/passwd"><w:document/>'); }))).toThrow('invalid_file');
    expect(parseReadableDocument(Buffer.from('Existing text'), 'txt', 'old').blocks[0].text).toBe('Existing text');
  });
  it('limits declared ZIP expansion before decompression', () => {
    const bytes = readingDocx(); const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let i = 0; i < bytes.length - 28; i++) if (view.getUint32(i, true) === 0x02014b50) { view.setUint32(i + 24, 101 * 1024 * 1024, true); break; }
    expect(() => parse(bytes)).toThrow('text_too_large');
  });
});
