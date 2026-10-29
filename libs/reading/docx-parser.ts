import { unzipSync, strFromU8 } from 'fflate';
import { parseDocument } from 'htmlparser2';
import { readingConfig } from '../../config/reading';
import { ReadingParseError, validateReadableContent, type ReadableContent, type ReadingBlock } from './content';
import { readingImageType, resolveReadingImagePath, type ReadingImage, type ReadingAsset } from './images';

type Node = ReturnType<typeof parseDocument>['children'][number];
const name = (node: Node) => 'name' in node ? node.name.split(':').at(-1)!.toLowerCase() : '';
const children = (node: Node): Node[] => 'children' in node ? node.children : [];
const attr = (node: Node | undefined, key: string) => node && 'attribs' in node ? Object.entries(node.attribs).find(([name]) => name.split(':').at(-1)!.toLowerCase() === key)?.[1] : undefined;
const child = (node: Node | undefined, tag: string) => node && children(node).find(node => name(node) === tag);
function all(node: Node, tag: string): Node[] { return children(node).flatMap(node => [...(name(node) === tag ? [node] : []), ...all(node, tag)]); }
function xml(bytes: Uint8Array | undefined): Node {
  if (!bytes) throw new ReadingParseError('invalid_file');
  const text = strFromU8(bytes);
  // OOXML does not need DTDs or entity expansion. Never resolve external entities.
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new ReadingParseError('invalid_file');
  return parseDocument(text, { xmlMode: true, decodeEntities: true });
}
const on = (node: Node | undefined) => !!node && !['0', 'false', 'off'].includes(attr(node, 'val') || '');
const span = (value?: string) => Math.min(1000, Math.max(1, Number.parseInt(value || '') || 1));
function packagePath(base: string, target: string) { return resolveReadingImagePath(target.startsWith('/') ? '' : base, target.startsWith('/') ? target.slice(1) : target); }

/** Reads the OOXML package directly into the existing safe, reflowable reader model. */
export function parseReadableDocx(bytes: Uint8Array, fallbackTitle: string): ReadableContent {
  try {
    let expanded = 0;
    const files = unzipSync(bytes, { filter: entry => {
      expanded += entry.originalSize;
      if (expanded > readingConfig.maxExpandedBytes) throw new ReadingParseError('text_too_large');
      return /\.(xml|rels)$/i.test(entry.name) || !!readingImageType(entry.name);
    } });
    if (!files['[Content_Types].xml']) throw new ReadingParseError('invalid_file');
    type Relationship = { type: string; target: string; external: boolean };
    function relationships(path: string) {
      const result = new Map<string, Relationship>();
      if (files[path]) for (const rel of all(xml(files[path]), 'relationship')) {
        const id = attr(rel, 'id');
        if (id) result.set(id, { type: attr(rel, 'type') || '', target: attr(rel, 'target') || '', external: attr(rel, 'targetmode')?.toLowerCase() === 'external' });
      }
      return result;
    }
    const office = [...relationships('_rels/.rels').values()].find(rel => rel.type.endsWith('/officeDocument') && !rel.external);
    const entryPath = office && packagePath('', office.target);
    if (!entryPath) throw new ReadingParseError('invalid_file');
    const mainPath = entryPath;
    const document = xml(files[mainPath]);
    const root = child(document, 'document'), body = child(root, 'body');
    if (!root || !body) throw new ReadingParseError('invalid_file');
    const relPath = mainPath.replace(/([^/]+)$/, '_rels/$1.rels');
    const rels = relationships(relPath);
    const assets: Record<string, ReadingAsset> = {};
    const blocks: ReadingBlock[] = [];
    const styles = new Map<string, Node>();
    const styleRel = [...rels.values()].find(rel => rel.type.endsWith('/styles') && !rel.external);
    const stylePath = styleRel && packagePath(mainPath, styleRel.target);
    if (stylePath && files[stylePath]) for (const style of all(xml(files[stylePath]), 'style')) styles.set(attr(style, 'styleid') || '', style);
    function heading(properties?: Node): number | undefined {
      let outline = attr(child(properties, 'outlinelvl'), 'val');
      let styleId = attr(child(properties, 'pstyle'), 'val');
      const seen = new Set<string>();
      while (styleId && !seen.has(styleId) && seen.size < 20) {
        seen.add(styleId);
        const style = styles.get(styleId);
        outline ??= attr(child(child(style, 'ppr'), 'outlinelvl'), 'val');
        const match = /^(?:heading|标题)\s*([1-6])$/i.exec(attr(child(style, 'name'), 'val') || styleId);
        if (match && outline === undefined) return Number(match[1]);
        styleId = attr(child(style, 'basedon'), 'val');
      }
      const level = Number(outline);
      return outline !== undefined && level >= 0 && level < 6 ? level + 1 : undefined;
    }
    const numberingRel = [...rels.values()].find(rel => rel.type.endsWith('/numbering') && !rel.external);
    const numberingPath = numberingRel && packagePath(mainPath, numberingRel.target);
    const numbering = numberingPath && files[numberingPath] ? xml(files[numberingPath]) : undefined;
    const counters = new Map<string, number>();
    function listPrefix(properties?: Node) {
      const direct = child(properties, 'numpr');
      let inherited: Node | undefined, styleId = attr(child(properties, 'pstyle'), 'val');
      const seen = new Set<string>();
      while (styleId && !seen.has(styleId) && seen.size < 20) {
        seen.add(styleId);
        const style = styles.get(styleId);
        inherited = child(child(style, 'ppr'), 'numpr');
        if (inherited) break;
        styleId = attr(child(style, 'basedon'), 'val');
      }
      const id = attr(child(direct, 'numid'), 'val') ?? attr(child(inherited, 'numid'), 'val');
      if (!id || id === '0') return '';
      const ilvl = attr(child(direct, 'ilvl'), 'val') ?? attr(child(inherited, 'ilvl'), 'val') ?? '0';
      const num = numbering && all(numbering, 'num').find(node => attr(node, 'numid') === id);
      const abstractId = attr(child(num, 'abstractnumid'), 'val');
      const abstract = numbering && all(numbering, 'abstractnum').find(node => attr(node, 'abstractnumid') === abstractId);
      const level = abstract && children(abstract).find(node => name(node) === 'lvl' && attr(node, 'ilvl') === ilvl);
      if (attr(child(level, 'numfmt'), 'val') === 'bullet') return '• ';
      const key = `${id}:${ilvl}`, start = Number(attr(child(level, 'start'), 'val')) || 1;
      const count = (counters.get(key) ?? start - 1) + 1; counters.set(key, count);
      return `${count}. `;
    }
    function images(node: Node): ReadingImage[] {
      const result: ReadingImage[] = [];
      const properties = all(node, 'docpr')[0];
      const extent = all(node, 'extent')[0];
      for (const blip of [...all(node, 'blip'), ...all(node, 'imagedata')]) {
        const id = attr(blip, 'embed') || attr(blip, 'id');
        const rel = id && rels.get(id);
        // External and non-image relationships are never fetched or embedded.
        if (!rel || rel.external || !rel.type.endsWith('/image')) continue;
        const path = packagePath(mainPath, rel.target);
        if (!path) continue;
        const type = readingImageType(path);
        if (type && files[path]) assets[path] = { bytes: files[path], type };
        const width = Math.round(Number(attr(extent, 'cx')) / 9525), height = Math.round(Number(attr(extent, 'cy')) / 9525);
        result.push({ src: `reading-asset:${path}`, alt: attr(properties, 'descr') || attr(properties, 'title') || '', ...(width > 0 && height > 0 ? { width, height } : {}) });
      }
      return result;
    }
    function text(node: Node): string {
      const tag = name(node);
      if (['del', 'movefrom', 'drawing', 'pict', 'instrtext', 'object'].includes(tag)) return '';
      if (tag === 'r' && on(child(child(node, 'rpr'), 'vanish'))) return '';
      if (tag === 't') return children(node).map(node => 'data' in node ? node.data : '').join('');
      if (tag === 'tab') return '\t';
      if (tag === 'br' || tag === 'cr') return '\n';
      return children(node).map(text).join('');
    }
    function paragraph(node: Node) {
      const properties = child(node, 'ppr'), level = heading(properties);
      let pending = '', prefix = listPrefix(properties);
      const flush = () => { if (pending.trim()) { blocks.push({ id: '', kind: level ? 'heading' : 'paragraph', text: prefix + pending.trim(), ...(level ? { level } : {}) }); prefix = ''; } pending = ''; };
      function visit(node: Node) {
        const tag = name(node);
        if (tag === 'ppr' || tag === 'del' || tag === 'movefrom' || tag === 'object') return;
        if (tag === 'r' && on(child(child(node, 'rpr'), 'vanish'))) return;
        if (tag === 'drawing' || tag === 'pict') {
          const found = images(node);
          if (found.length) { flush(); found.forEach(image => blocks.push({ id: '', text: '', kind: 'image', image })); }
        } else if (['t', 'tab', 'br', 'cr'].includes(tag)) pending += text(node);
        else children(node).forEach(visit);
      }
      children(node).forEach(visit); flush();
    }
    let tableIndex = 0;
    function table(node: Node) {
      const id = `docx-table-${++tableIndex}`;
      type Cell = NonNullable<ReadingBlock['table']>['cells'][number];
      let previous = new Map<number, Cell>();
      for (const row of children(node).filter(node => name(node) === 'tr')) {
        const cells: Cell[] = [], active = new Map<number, Cell>();
        const rowHeader = on(child(child(row, 'trpr'), 'tblheader'));
        let column = Number(attr(child(child(row, 'trpr'), 'gridbefore'), 'val')) || 0;
        for (const tc of children(row).filter(node => name(node) === 'tc')) {
          const props = child(tc, 'tcpr'), colSpan = span(attr(child(props, 'gridspan'), 'val'));
          const merge = child(props, 'vmerge'), continuing = merge && attr(merge, 'val') !== 'restart';
          const paragraphs = all(tc, 'p');
          const value = paragraphs.map(text).filter(value => value.trim()).join('\n');
          const pictures = paragraphs.flatMap(images);
          const origin = previous.get(column);
          if (continuing && origin && origin.colSpan === colSpan) {
            origin.rowSpan++;
            if (value) origin.text += `\n${value}`;
            if (pictures.length) origin.images = [...(origin.images || []), ...pictures];
            active.set(column, origin);
          } else {
            const cell: Cell = { text: value, header: rowHeader, colSpan, rowSpan: 1, ...(pictures.length ? { images: pictures } : {}) };
            cells.push(cell);
            if (merge) active.set(column, cell);
          }
          column += colSpan;
        }
        previous = active;
        // Empty rows still maintain the grid and merge geometry; they have stable locators too.
        blocks.push({ id: '', kind: 'paragraph', text: cells.map(cell => cell.text).join('\t'), table: { id, cells } });
      }
    }
    function walk(node: Node) {
      const tag = name(node);
      if (tag === 'p') paragraph(node);
      else if (tag === 'tbl') table(node);
      else if (!['del', 'movefrom', 'sectpr', 'altchunk'].includes(tag)) children(node).forEach(walk);
    }
    children(body).forEach(walk);
    if (!blocks.some(block => block.text.trim() || block.image || block.table?.cells.some(cell => cell.images?.length))) throw new ReadingParseError('no_text');
    const core = files['docProps/core.xml'] && xml(files['docProps/core.xml']);
    const titleNode = core && all(core, 'title')[0];
    const title = titleNode ? children(titleNode).map(node => 'data' in node ? node.data : '').join('').trim() : '';
    return validateReadableContent({ title: title || fallbackTitle, blocks, assets });
  } catch (error) {
    if (error instanceof ReadingParseError) throw error;
    throw new ReadingParseError('invalid_file');
  }
}
