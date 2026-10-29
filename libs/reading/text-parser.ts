import { unzipSync, strFromU8 } from 'fflate';
import { parseDocument, DomUtils } from 'htmlparser2';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import { readingImageType, resolveReadingImagePath, type ReadingAsset, type ReadingImage } from './images';
import { parseReadableDocx } from './docx-parser';
import { ReadingParseError, validateReadableContent as validate, type ReadingBlock, type ReadableContent } from './content';
import { readingConfig, type ReadingFormat } from '../../config/reading';

type HtmlNode = ReturnType<typeof parseDocument>['children'][number];
export { ReadingParseError } from './content';
export type { ReadingBlock, ReadableContent } from './content';
export type TextFormat = Exclude<ReadingFormat, 'pdf' | 'web'>;
const localName = (name: string) => name.split(':').at(-1)!.toLowerCase();
const isTag = (node: HtmlNode): node is HtmlNode & { name: string; attribs: Record<string, string>; children: HtmlNode[] } => 'name' in node && 'attribs' in node;
const elements = (nodes: HtmlNode[], tag: string) => DomUtils.findAll(node => localName(node.name) === tag, nodes);
const clean = (text: string) => text.replace(/\s+/g, ' ').trim();
const ignoredTags = new Set(['script', 'style', 'head', 'nav', 'iframe', 'object', 'svg', 'math', 'form']);
function plainText(node: HtmlNode): string {
  if (isTag(node) && (ignoredTags.has(localName(node.name)) || 'hidden' in node.attribs)) return '';
  if (isTag(node) && localName(node.name) === 'br') return '\n';
  if ('data' in node && node.type === 'text') return node.data;
  return 'children' in node ? node.children.map(plainText).join('') : '';
}
export function decodeReadingText(bytes: Uint8Array): string {
  try {
    const bomEncoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : undefined;
    let text: string;
    if (bomEncoding) text = new TextDecoder(bomEncoding, { fatal: true }).decode(bytes);
    else {
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
      catch {
        // GB18030 also decodes legacy GBK/GB2312 Chinese books. A malformed
        // explicit UTF-8 BOM must not be reinterpreted as another encoding.
        if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) throw new Error('Invalid UTF-8');
        text = new TextDecoder('gb18030', { fatal: true }).decode(bytes);
      }
    }
    text = text.replace(/\r\n?/g, '\n');
    if (text.includes('\0')) throw new Error('Binary data');
    if (text.length > readingConfig.maxTextCharacters) throw new ReadingParseError('text_too_large');
    return text;
  } catch (error) {
    if (error instanceof ReadingParseError) throw error;
    throw new ReadingParseError('unsupported_encoding');
  }
}
// Resolve package-relative EPUB paths without accessing the network or filesystem.
function resolveEntry(base: string, href: string): string {
  let decoded: string;
  try { decoded = decodeURIComponent(href.split('#')[0].split('?')[0]); } catch { throw new ReadingParseError('invalid_file'); }
  if (/^[a-z][a-z\d+.-]*:/i.test(decoded) || decoded.startsWith('/') || decoded.includes('\\')) throw new ReadingParseError('invalid_file');
  const parts = base.split('/').slice(0, -1);
  for (const part of decoded.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') { if (!parts.length) throw new ReadingParseError('invalid_file'); parts.pop(); }
    else parts.push(part);
  }
  return parts.join('/');
}
function epubBlocks(html: string, href: string, addAsset: (path: string) => void): ReadingBlock[] {
  const dom = parseDocument(html, { decodeEntities: true });
  const body = elements(dom.children, 'body')[0];
  const blocks: ReadingBlock[] = [];
  let tableIndex = 0;
  const tableIds = new Map<HtmlNode, string>();
  function add(text: string, kind: ReadingBlock['kind'] = 'paragraph', level?: number) {
    text = kind === 'code' ? text.trim() : clean(text);
    if (text) blocks.push({ id: '', text, kind, level, href });
  }
  function images(nodes: HtmlNode[]) {
    for (const node of nodes) {
      if (!isTag(node) || ['script', 'style', 'head', 'nav'].includes(localName(node.name)) || 'hidden' in node.attribs) continue;
      const tag = localName(node.name);
      if (tag === 'img' || tag === 'image') {
        const path = resolveReadingImagePath(href, node.attribs.src || node.attribs.href || node.attribs['xlink:href'] || '');
        if (path && readingImageType(path)) {
          addAsset(path);
          const width = Number.parseInt(node.attribs.width), height = Number.parseInt(node.attribs.height);
          blocks.push({ id: '', text: '', kind: 'image', href, image: { src: `epub-asset:${path}`, alt: node.attribs.alt || '',
            ...(width > 0 && height > 0 ? { width, height } : {}) } });
        }
      } else images(node.children);
    }
  }
  function walk(nodes: HtmlNode[]) {
    let inline = '';
    const flush = () => { add(inline); inline = ''; };
    for (const node of nodes) {
      if (!isTag(node)) { inline += plainText(node); continue; }
      const tag = localName(node.name);
      if (tag === 'img' || tag === 'image' || tag === 'svg') { flush(); images([node]); continue; }
      if (ignoredTags.has(tag) || 'hidden' in node.attribs || node.attribs['aria-hidden'] === 'true') continue;
      if (/^h[1-6]$/.test(tag) || ['p', 'pre', 'li', 'dt', 'dd', 'blockquote', 'tr'].includes(tag)) {
        flush(); add(plainText(node), /^h[1-6]$/.test(tag) ? 'heading' : tag === 'pre' ? 'code' : 'paragraph', /^h[1-6]$/.test(tag) ? Number(tag[1]) : undefined);
        if (tag === 'tr' && clean(plainText(node)) && blocks.at(-1)?.kind === 'paragraph' && blocks.at(-1)?.text === clean(plainText(node))) {
          let table: HtmlNode | null = node.parent;
          while (table && (!isTag(table) || localName(table.name) !== 'table')) table = table.parent;
          if (table) {
            if (!tableIds.has(table)) tableIds.set(table, `${href}:table-${++tableIndex}`);
            blocks.at(-1)!.table = { id: tableIds.get(table)!, cells: node.children.filter(cell => isTag(cell) && ['td', 'th'].includes(localName(cell.name))).map(cell => {
              const element = cell as HtmlNode & { name: string; attribs: Record<string, string> };
              const span = (value: string) => Math.min(1000, Math.max(1, Number.parseInt(value) || 1));
              return { text: clean(plainText(cell)), header: localName(element.name) === 'th', colSpan: span(element.attribs.colspan), rowSpan: span(element.attribs.rowspan) };
            }) };
          }
        }
        images(node.children);
      } else if (['div', 'section', 'article', 'main', 'ul', 'ol', 'table', 'tbody', 'header', 'footer', 'figure', 'figcaption'].includes(tag)) {
        flush(); walk(node.children);
      } else { inline += plainText(node); images(node.children); }
    }
    flush();
  }
  walk(body ? body.children : dom.children);
  const chapter = blocks.find(block => block.kind === 'heading')?.text;
  return blocks.map(block => ({ ...block, chapter }));
}
export function parseReadableEpub(bytes: Uint8Array, fallbackTitle: string): ReadableContent {
  try {
    let expanded = 0;
    const assets: Record<string, ReadingAsset> = {};
    const files = unzipSync(bytes, { filter: entry => {
      expanded += entry.originalSize;
      if (expanded > readingConfig.maxExpandedBytes) throw new ReadingParseError('text_too_large');
      return /\.(xml|opf|html?|xhtml)$/i.test(entry.name) || !!readingImageType(entry.name);
    } });
    const container = files['META-INF/container.xml'];
    if (!container) throw new ReadingParseError('invalid_file');
    const containerDom = parseDocument(strFromU8(container), { xmlMode: true });
    const rootfile = elements(containerDom.children, 'rootfile')[0]?.attribs['full-path'];
    const packagePath = rootfile && resolveEntry('', rootfile);
    if (!packagePath || !files[packagePath]) throw new ReadingParseError('invalid_file');
    const opf = parseDocument(strFromU8(files[packagePath]), { xmlMode: true });
    const manifest = new Map(elements(opf.children, 'item').map(item => [item.attribs.id, item.attribs]));
    const spine = elements(opf.children, 'spine')[0];
    if (!spine) throw new ReadingParseError('invalid_file');
    const blocks: ReadingBlock[] = [];
    for (const ref of elements(spine.children, 'itemref')) {
      if (ref.attribs.linear === 'no') continue;
      const item = manifest.get(ref.attribs.idref);
      if (!item) throw new ReadingParseError('invalid_file');
      if (item.properties?.split(/\s+/).includes('nav')) continue;
      if (!['application/xhtml+xml', 'text/html'].includes(item['media-type'])) continue;
      const href = resolveEntry(packagePath, item.href || '');
      if (!files[href]) throw new ReadingParseError('invalid_file');
      blocks.push(...epubBlocks(strFromU8(files[href]), href, path => {
        const type = readingImageType(path);
        if (files[path] && type) assets[path] = { bytes: files[path], type };
      }));
      if (blocks.length > readingConfig.maxParagraphs) throw new ReadingParseError('text_too_large');
    }
    const title = clean(DomUtils.textContent(elements(opf.children, 'title')[0] || [])) || fallbackTitle;
    return validate({ title, blocks, assets });
  } catch (error) {
    if (error instanceof ReadingParseError) throw error;
    throw new ReadingParseError('invalid_file');
  }
}

type MarkdownNode = { type: string; identifier?: string; url?: string; value?: string; alt?: string | null; depth?: number; children?: MarkdownNode[]; position?: { start: { offset?: number }; end: { offset?: number } } };
function markdownText(node: MarkdownNode): string {
  if (node.type === 'html') return '';
  if (node.value !== undefined) return node.value;
  if (node.type === 'image' || node.type === 'imageReference') return node.alt || '';
  return (node.children || []).map(markdownText).join(['list', 'listItem', 'blockquote'].includes(node.type) ? '\n' : '');
}
const markdownParser = unified().use(remarkParse);
export function parseReadableDocument(bytes: Uint8Array, format: TextFormat, title: string): ReadableContent {
  if (format === 'docx') return parseReadableDocx(bytes, title);
  if (format === 'epub') return parseReadableEpub(bytes, title);
  const text = decodeReadingText(bytes);
  if (format === 'txt') return validate({ title, blocks: text.split(/\n[\t ]*\n+/).filter(part => part.trim()).map(part => ({ id: '', text: part.trim(), kind: 'paragraph' })) });
  const tree = markdownParser.parse(text);
  const blocks: ReadingBlock[] = [];
  const imageSources = new Set<string>();
  const definitionUrls = new Map(tree.children.filter(item => item.type === 'definition').map(item => [item.identifier, item.url]));
  function findImages(node: MarkdownNode): boolean {
    let found = false;
    if (node.type === 'image' || node.type === 'imageReference') {
      const url = node.url || (node.identifier ? definitionUrls.get(node.identifier) : undefined);
      if (url) { imageSources.add(url); found = true; }
    }
    for (const child of node.children || []) if (findImages(child)) found = true;
    return found;
  }
  const definitions = new Map(tree.children.filter(item => item.type === 'definition').map(item => [item.identifier, text.slice(item.position!.start.offset, item.position!.end.offset)]));
  function referencedDefinitions(node: MarkdownNode, used = new Set<string>()): Set<string> {
    if ((node.type === 'linkReference' || node.type === 'imageReference') && node.identifier) used.add(node.identifier);
    node.children?.forEach(child => referencedDefinitions(child, used));
    return used;
  }
  for (const node of tree.children) {
    if (node.type === 'html' || node.type === 'definition' || node.type === 'thematicBreak') continue;
    const value = markdownText(node).trim();
    const hasImages = findImages(node);
    if (!value && !hasImages) continue;
    // Include definitions when rendering separate blocks so reference links resolve.
    const references = [...referencedDefinitions(node)].map(id => definitions.get(id)).filter(Boolean).join('\n');
    blocks.push({ id: '', text: value, kind: !value ? 'image' : node.type === 'heading' ? 'heading' : 'markdown', level: node.type === 'heading' ? node.depth : undefined,
      markdown: text.slice(node.position!.start.offset, node.position!.end.offset) + (references ? `\n\n${references}` : '') });
  }
  return validate({ title, blocks, imageSources: [...imageSources] });
}
