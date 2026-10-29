"use client";
import { createElement, memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown, { defaultUrlTransform } from 'react-markdown';
import { ReaderImage } from './reader-image';
import { attachReaderZoomGestures } from './reader-gestures';
import type { ReadableContent, ReadingBlock } from '@libs/reading/text-parser';
import { useTranslation } from '@/hooks/use-translation';

type Marker = { page: number; index: number; active: boolean; open?: boolean };
type Props = {
  content: ReadableContent; currentPage: number; scale: number;
  pageRequest?: { page: number; request: number };
  onPageChange: (page: number) => void; onScaleChange: (scale: number) => void;
  onTextSelect: (text: string, page: number, top: number) => void;
  markers: Marker[]; onMarkerClick: (index: number) => void;
};
const BlockContent = memo(function BlockContent({ block, urls, basePath }: { block: ReadingBlock; urls: Record<string, string>; basePath?: string }) {
  if (block.markdown) return <ReactMarkdown skipHtml urlTransform={(url, key, node) => node.tagName === 'img' ? url : defaultUrlTransform(url)} components={{
    img: ({ src, alt }) => <ReaderImage image={{ src: typeof src === 'string' ? src : '', alt: alt || '' }} urls={urls} basePath={basePath}/>,
    a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{children}</a>,
  }}>{block.markdown}</ReactMarkdown>;
  if (block.image) return <ReaderImage image={block.image} urls={urls}/>;
  if (block.kind === 'heading') return createElement(`h${Math.min(6, Math.max(1, block.level || 2))}`, null, block.text);
  if (block.kind === 'code') return <pre><code>{block.text}</code></pre>;
  return <p>{block.text}</p>;
});

export function TextViewer({ content, currentPage, scale, pageRequest, onPageChange, onScaleChange, onTextSelect, markers, onMarkerClick }: Props) {
  const { t } = useTranslation(); const text = t.readingRecord;
  const host = useRef<HTMLDivElement>(null);
  const initialPage = useRef(currentPage); initialPage.current = currentPage;
  const scaleRef = useRef(scale); scaleRef.current = scale;
  const scaleChangeRef = useRef(onScaleChange); scaleChangeRef.current = onScaleChange;
  useEffect(() => {
    const root = host.current; if (!root) return;
    return attachReaderZoomGestures(root, () => scaleRef.current, value => {
      if (value === scaleRef.current) return;
      scaleRef.current = value;
      scaleChangeRef.current(value);
    });
  }, []);
  const anchor = useRef({ page: currentPage, offset: 24, scrollTop: 0 });
  const [assetUrls, setAssetUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    const urls: Record<string, string> = {};
    for (const [path, asset] of Object.entries(content.assets || {})) urls[path] = URL.createObjectURL(new Blob([new Uint8Array(asset.bytes)], { type: asset.type }));
    setAssetUrls(previous => !Object.keys(urls).length && !Object.keys(previous).length ? previous : urls);
    return () => { Object.values(urls).forEach(url => URL.revokeObjectURL(url)); };
  }, [content]);
  const [highlighted, setHighlighted] = useState<number | null>(null);
  const headings = useMemo(() => content.blocks.flatMap(block => block.kind === 'heading' && block.paragraph ? [{ index: block.paragraph, text: block.text }] : []), [content]);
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
    goTo(initialPage.current);
    const root = host.current, article = root?.querySelector('article');
    if (!root || !article) return;
    // Images and font changes may change heights above the current passage.
    // Preserve its actual viewport offset rather than snapping it to the top.
    const observer = new ResizeObserver(() => {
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
    goTo(pageRequest.page); setHighlighted(pageRequest.page);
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
    if (value && block) onTextSelect(value, Number(block.dataset.paragraph), 0);
  }
  return <div className="text-viewer-shell">
    <div className="text-reader-toolbar">
      <strong title={content.title}>{content.title}</strong>
      {headings.length > 0 && <select aria-label={text.contents} value="" onChange={event => { const page = Number(event.target.value); goTo(page); onPageChange(page); }}>
        <option value="" disabled>{text.contents}</option>
        {headings.map(heading => <option key={heading.index} value={heading.index}>{heading.text}</option>)}
      </select>}
      <div className="text-font-controls"><button type="button" aria-label={text.decreaseFont} disabled={scale <= .75} onClick={() => onScaleChange(Math.max(.75, scale - .25))}>−</button><span>{Math.round(scale * 80)}%</span><button type="button" aria-label={text.increaseFont} disabled={scale >= 2.5} onClick={() => onScaleChange(Math.min(2.5, scale + .25))}>＋</button></div>
    </div>
    <div className="text-reader-scroll" ref={host} tabIndex={0} aria-label={text.textViewerLabel} onMouseUp={selectText} onKeyUp={selectText} onTouchEnd={selectText}>
      <article className="text-reader-document" style={{ fontSize: `${scale / 1.25 * 18}px` }}>
        {content.blocks.map((block, index) => {
          if (block.table && content.blocks[index - 1]?.table?.id === block.table.id) return null;
          const markerButtons = (row: ReadingBlock) => <div className="text-reader-markers">{(markersByParagraph.get(row.paragraph || 0) || []).map(marker => <button type="button" key={marker.index} className={marker.open ? 'is-open' : ''} aria-label={text.markerTitle} onClick={() => onMarkerClick(marker.index)}>♥</button>)}</div>;
          if (block.table) {
            const rows: ReadingBlock[] = [];
            for (let i = index; i < content.blocks.length && content.blocks[i].table?.id === block.table.id; i++) rows.push(content.blocks[i]);
            return <div key={block.id} className="text-reader-table"><table><tbody>{rows.map(row => <tr key={row.id} id={`reading-paragraph-${row.id}`} data-paragraph={row.paragraph} data-testid="reading-paragraph" className={highlighted === row.paragraph ? 'source-highlight' : undefined}>
              {row.table!.cells.map((cell, i) => createElement(cell.header ? 'th' : 'td', { key: i, colSpan: cell.colSpan, rowSpan: cell.rowSpan }, cell.text, cell.images?.map((image, index) => <ReaderImage key={index} image={image} urls={assetUrls}/>), i === 0 ? markerButtons(row) : null))}
            </tr>)}</tbody></table></div>;
          }
          return <section key={block.id} id={`reading-paragraph-${block.id}`} data-paragraph={block.paragraph} data-testid={block.paragraph ? "reading-paragraph" : "reading-image-block"} className={`text-reader-block${highlighted === block.paragraph ? ' source-highlight' : ''}`}>
            <BlockContent block={block} urls={assetUrls} basePath={content.basePath}/>{markerButtons(block)}
          </section>;
        })}
      </article>
    </div>
  </div>;
}
