"use client";
import { useSourceMarkerPositions } from './source-marker-positions';
import { captureSourceRanges, useSourceHighlights } from './source-highlights';
import type { SourceHighlight, SourceRange } from '@libs/reading/source-highlight';
import { createElement, memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown, { defaultUrlTransform } from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { MathText } from './math-text';
import { ReaderOutline } from './reader-outline';
import { ReaderVideo } from './reader-video';
import { ReaderImage } from './reader-image';
import { zoomTextAtPoint } from './text-zoom';
import { attachReaderZoomGestures, type ReaderZoomPoint } from './reader-gestures';
import type { ReadableContent, ReadingBlock } from '@libs/reading/text-parser';
import { useTranslation } from '@/hooks/use-translation';

type Marker = { source: SourceHighlight; mode?: 'ask'; page: number; index: number; active: boolean; open?: boolean };
type Props = {
  documentId: string;
  marks?: SourceHighlight[]; highlights?: SourceHighlight[];
  content: ReadableContent; currentPage: number; scale: number;
  onOpenLink?: (url: string) => void;
  pageRequest?: { page: number; request: number; sources?: SourceHighlight[] };
  onPageChange: (page: number) => void; onScaleChange: (scale: number) => void;
  onTextSelect: (text: string, page: number, top: number, ranges?: SourceRange[]) => void;
  markers: Marker[]; onMarkerClick: (index: number) => void;
};
const BlockContent = memo(function BlockContent({ block, urls, basePath, documentId }: { block: ReadingBlock; urls: Record<string, string>; basePath?: string; documentId: string }) {
  if (block.markdown) return <ReactMarkdown skipHtml remarkPlugins={[remarkMath]} rehypePlugins={[[rehypeKatex, { trust: false, throwOnError: false, maxExpand: 1000, maxSize: 20 }]]} urlTransform={(url, key, node) => node.tagName === 'img' ? url : defaultUrlTransform(url)} components={{
    img: ({ src, alt }) => <ReaderImage image={{ src: typeof src === 'string' ? src : '', alt: alt || '' }} urls={urls} basePath={basePath}/>,
    a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{children}</a>,
  }}>{block.markdown}</ReactMarkdown>;
  if (block.video) return <ReaderVideo video={block.video} documentId={documentId} urls={urls}/>;
  if (block.image) return <ReaderImage image={block.image} urls={urls}/>;
  if (block.kind === 'heading') return createElement(`h${Math.min(6, Math.max(1, block.level || 2))}`, null, block.link ? <a href={defaultUrlTransform(block.link)} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"><MathText text={block.text}/></a> : <MathText text={block.text}/>);
  if (block.kind === 'code') return <pre><code>{block.text}</code></pre>;
  if (block.links?.length) {
    const parts = []; let offset = 0;
    for (const link of block.links) {
      if (link.start < offset || link.end <= link.start || link.end > block.text.length) continue;
      parts.push(<MathText key={`text-${offset}`} text={block.text.slice(offset, link.start)}/>);
      parts.push(<a key={`link-${link.start}`} href={defaultUrlTransform(link.url)} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"><MathText text={block.text.slice(link.start, link.end)}/></a>);
      offset = link.end;
    }
    return <p>{parts}<MathText text={block.text.slice(offset)}/></p>;
  }
  return <p><MathText text={block.text}/></p>;
});

export function TextViewer({ documentId, marks = [], highlights = [], content, currentPage, scale, onOpenLink, pageRequest, onPageChange, onScaleChange, onTextSelect, markers, onMarkerClick }: Props) {
  const { t } = useTranslation(); const text = t.readingRecord;
  const host = useRef<HTMLDivElement>(null);
  useSourceMarkerPositions(host, markers, '[data-paragraph]');
  useSourceHighlights(host, highlights, '[data-paragraph]');
  useSourceHighlights(host, marks, '[data-paragraph]', 'mark');
  useSourceHighlights(host, pageRequest?.sources || [], '[data-paragraph]', 'focus', pageRequest?.request);
  const initialPage = useRef(currentPage); initialPage.current = currentPage;
  const scaleRef = useRef(scale); scaleRef.current = scale;
  const scaleChangeRef = useRef(onScaleChange); scaleChangeRef.current = onScaleChange;
  const anchor = useRef({ page: currentPage, offset: 24, scrollTop: 0 });
  const changeScale = (value: number, point?: ReaderZoomPoint) => {
    if (value === scaleRef.current) return;
    const root = host.current;
    if (root) {
      zoomTextAtPoint(root, value, point);
      const blocks = Array.from(root.querySelectorAll<HTMLElement>('[data-paragraph]'));
      const edge = root.getBoundingClientRect().top + 25;
      let low = 0, high = blocks.length - 1;
      while (low < high) { const mid = (low + high) >> 1; if (blocks[mid].getBoundingClientRect().bottom < edge) low = mid + 1; else high = mid; }
      if (blocks[low]) anchor.current = { page: Number(blocks[low].dataset.paragraph), offset: blocks[low].getBoundingClientRect().top - root.getBoundingClientRect().top, scrollTop: root.scrollTop };
    }
    if (root) onPageChange(anchor.current.page);
    scaleRef.current = value; scaleChangeRef.current(value);
  };
  const changeScaleRef = useRef(changeScale); changeScaleRef.current = changeScale;
  useEffect(() => {
    const root = host.current; if (!root) return;
    return attachReaderZoomGestures(root, () => scaleRef.current, (value, point) => changeScaleRef.current(value, point));
  }, []);
  const [assetUrls, setAssetUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    const urls: Record<string, string> = {};
    for (const [path, asset] of Object.entries(content.assets || {})) urls[path] = URL.createObjectURL(new Blob([new Uint8Array(asset.bytes)], { type: asset.type }));
    setAssetUrls(previous => !Object.keys(urls).length && !Object.keys(previous).length ? previous : urls);
    return () => { Object.values(urls).forEach(url => URL.revokeObjectURL(url)); };
  }, [content]);
  const [highlighted, setHighlighted] = useState<number | null>(null);
  const outline = useMemo(() => content.blocks.flatMap(block => block.kind === 'heading' && block.paragraph ? [{ id: block.id, label: block.text, level: block.level || 1, target: block.paragraph }] : []), [content]);
  const markersByParagraph = useMemo(() => {
    const result = new Map<number, Marker[]>();
    for (const marker of markers) { if (marker.active) result.set(marker.page, [...(result.get(marker.page) || []), marker]); }
    return result;
  }, [markers]);
  const goTo = (page: number) => {
    const root = host.current;
    const block = root?.querySelector<HTMLElement>(`[data-paragraph="${page}"]`);
    if (!root || !block) return;
    root.scrollTo({ top: Math.max(0, root.scrollTop + block.getBoundingClientRect().top - root.getBoundingClientRect().top - 24), behavior: 'instant' });
    anchor.current = { page, offset: block.getBoundingClientRect().top - root.getBoundingClientRect().top, scrollTop: root.scrollTop };
  };
  useLayoutEffect(() => {
    const initialRoot = host.current; if (initialRoot) zoomTextAtPoint(initialRoot, scaleRef.current);
    goTo(initialPage.current);
    const root = host.current, article = root?.querySelector('article');
    if (!root || !article) return;
    // Images and font changes may change heights above the current passage.
    // Preserve its actual viewport offset rather than snapping it to the top.
    let width = root.clientWidth;
    const observer = new ResizeObserver(() => {
      if (width !== root.clientWidth) { width = root.clientWidth; zoomTextAtPoint(root, scaleRef.current); }
      const block = root.querySelector<HTMLElement>(`[data-paragraph="${anchor.current.page}"]`);
      if (!block) return;
      const offset = anchor.current.offset - (root.scrollTop - anchor.current.scrollTop);
      const delta = block.getBoundingClientRect().top - root.getBoundingClientRect().top - offset;
      if (Math.abs(delta) > .5) root.scrollTop += delta;
      anchor.current = { ...anchor.current, offset, scrollTop: root.scrollTop };
    });
    observer.observe(article); observer.observe(root);
    return () => observer.disconnect();
  }, [content]);
  useEffect(() => {
    if (!pageRequest) return;
    goTo(pageRequest.page); setHighlighted(pageRequest.sources?.length ? null : pageRequest.page);
    const timer = setTimeout(() => setHighlighted(null), 1800);
    return () => clearTimeout(timer);
  }, [pageRequest]);
  useEffect(() => {
    const root = host.current; if (!root) return;
    const blocks = Array.from(root.querySelectorAll<HTMLElement>('[data-paragraph]'));
    let frame = 0;
    const scroll = () => {
      // Ignore the scroll event queued by our own resize compensation. Another
      // image state change may already have altered geometry before it arrives.
      if (!blocks.length || root.scrollTop === anchor.current.scrollTop) return;
      const edge = root.getBoundingClientRect().top + 25;
      let low = 0, high = blocks.length - 1;
      while (low < high) { const mid = (low + high) >> 1; if (blocks[mid].getBoundingClientRect().bottom < edge) low = mid + 1; else high = mid; }
      const page = Number(blocks[low].dataset.paragraph);
      // Capture geometry synchronously; a loading/error image can resize before
      // the next animation frame. Only the persistence notification is deferred.
      anchor.current = { page, offset: blocks[low].getBoundingClientRect().top - root.getBoundingClientRect().top, scrollTop: root.scrollTop };
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; onPageChange(anchor.current.page); });
    };
    root.addEventListener('scroll', scroll, { passive: true });
    return () => { root.removeEventListener('scroll', scroll); cancelAnimationFrame(frame); };
  }, [content, onPageChange]);
  function selectText() {
    const root = host.current, selection = window.getSelection();
    if (!root || !selection?.rangeCount || selection.isCollapsed) return;
    const range = selection.getRangeAt(0);
    if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return;
    const start = range.startContainer.nodeType === Node.ELEMENT_NODE ? range.startContainer as Element : range.startContainer.parentElement;
    const block = start?.closest<HTMLElement>('[data-paragraph]');
    const value = selection.toString().trim();
    if (value && block) onTextSelect(value, Number(block.dataset.paragraph), 0, captureSourceRanges(root, selection, '[data-paragraph]'));
  }
  return <div className="text-viewer-shell reader-with-outline">
    <ReaderOutline items={outline} current={currentPage} navigate={page => { goTo(page); onPageChange(page); }}/>
    <div className="reader-content-pane">
    <div className="pdf-zoom-controls" role="group" aria-label={text.zoom}>
      <button type="button" aria-label={text.decreaseFont} disabled={scale <= .75} onClick={() => changeScale(Math.max(.75, scale - .25))}>−</button><span>{Math.round(scale * 80)}%</span><button type="button" aria-label={text.increaseFont} disabled={scale >= 2.5} onClick={() => changeScale(Math.min(2.5, scale + .25))}>＋</button>
    </div>
    <div className="text-reader-scroll" ref={host} tabIndex={0} aria-label={text.textViewerLabel} onMouseUp={selectText} onKeyUp={selectText} onTouchEnd={selectText}>
      <div className="text-reader-zoom-canvas"><article className="text-reader-document" onClick={event => {
        if (!onOpenLink || !(event.target instanceof Element)) return;
        const link = event.target.closest<HTMLAnchorElement>('a[href]');
        if (!link || !event.currentTarget.contains(link)) return;
        const href = link.getAttribute('href');
        if (!href || !/^https?:\/\//i.test(href)) return;
        event.preventDefault();
        onOpenLink(href);
      }} style={{ fontSize: '18px', zoom: scale / 1.25 }}>
        {content.blocks.map((block, index) => {
          if (block.table && content.blocks[index - 1]?.table?.id === block.table.id) return null;
          const markerButtons = (row: ReadingBlock) => <div className="text-reader-markers">{(markersByParagraph.get(row.paragraph || 0) || []).map(marker => <button type="button" key={marker.index} data-source-marker={marker.index} data-mode={marker.mode || 'quiz'} className={marker.open ? 'is-open' : ''} aria-expanded={!!marker.open} aria-label={marker.open ? text.close : text.markerTitle} onClick={() => onMarkerClick(marker.index)}>{text.markerSymbol}</button>)}</div>;
          if (block.table) {
            const rows: ReadingBlock[] = [];
            for (let i = index; i < content.blocks.length && content.blocks[i].table?.id === block.table.id; i++) rows.push(content.blocks[i]);
            return <div key={block.id} className="text-reader-table"><table><tbody>{rows.map(row => <tr key={row.id} id={`reading-paragraph-${row.id}`} data-paragraph={row.paragraph} data-testid="reading-paragraph" className={highlighted === row.paragraph ? 'source-highlight' : undefined}>
              {row.table!.cells.map((cell, i) => createElement(cell.header ? 'th' : 'td', { key: i, colSpan: cell.colSpan, rowSpan: cell.rowSpan }, <MathText text={cell.text}/>, cell.images?.map((image, index) => <ReaderImage key={index} image={image} urls={assetUrls}/>), cell.videos?.map((video, index) => <ReaderVideo key={`video-${index}`} video={video} documentId={documentId} urls={assetUrls}/>), i === 0 ? markerButtons(row) : null))}
            </tr>)}</tbody></table></div>;
          }
          return <section key={block.id} id={`reading-paragraph-${block.id}`} data-paragraph={block.paragraph} data-testid={block.paragraph ? "reading-paragraph" : "reading-image-block"} className={`text-reader-block${highlighted === block.paragraph ? ' source-highlight' : ''}`}>
            <BlockContent documentId={documentId} block={block} urls={assetUrls} basePath={content.basePath}/>{markerButtons(block)}
          </section>;
        })}
      </article></div>
    </div>
    </div>
  </div>;
}
