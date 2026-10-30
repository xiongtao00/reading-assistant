"use client";
import { useSourceMarkerPositions } from './source-marker-positions';
import { captureSourceRanges, useSourceHighlights } from './source-highlights';
import type { SourceHighlight, SourceRange } from '@libs/reading/source-highlight';
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ReaderOutline, type ReaderOutlineItem } from "./reader-outline";
import { readPdfOutline } from "./pdf-outline";
import { useTranslation } from "@/hooks/use-translation";
import { zoomPdfAtPoint, type PdfZoomPoint } from "./pdf-zoom";
import { attachPdfZoomGestures } from "./pdf-gestures";
import { attachPdfPageRendering, type PdfRenderEntry } from "./pdf-renderer";
import type { PDFDocumentLoadingTask } from "pdfjs-dist";

export function PdfViewer({ marks = [], highlights = [], src, currentPage, scale, pageRequest, onScaleChange, onPageChange, onTextSelect, markers = [], onMarkerClick }: { marks?: SourceHighlight[]; highlights?: SourceHighlight[]; src: string; currentPage: number; scale: number; pageRequest?: { page: number; request: number; sources?: SourceHighlight[] }; onScaleChange: (scale: number) => void; onPageChange: (page: number) => void; onTextSelect: (text: string, page: number, top: number, ranges?: SourceRange[]) => void; markers?: Array<{ source: SourceHighlight; mode?: 'ask'; page: number; index: number; top: number; active: boolean; open?: boolean }>; onMarkerClick?: (index: number) => void }) {
  const [outline, setOutline] = useState<ReaderOutlineItem[]>([]);
  const host = useRef<HTMLDivElement>(null); const pages = useRef<HTMLDivElement[]>([]); const [pageCount, setPageCount] = useState(0); const markerClickRef = useRef(onMarkerClick); markerClickRef.current = onMarkerClick; const textSelectRef = useRef(onTextSelect); textSelectRef.current = onTextSelect;
  useSourceMarkerPositions(host, markers, '.pdf-text-layer');
  useSourceHighlights(host, highlights, '.pdf-text-layer');
  useSourceHighlights(host, marks, '.pdf-text-layer', 'mark');
  useSourceHighlights(host, pageRequest?.sources || [], '.pdf-text-layer', 'focus', pageRequest?.request);
  const { t } = useTranslation();
  const scaleChangeRef = useRef(onScaleChange); scaleChangeRef.current = onScaleChange;
  const setScale = (value: number | ((previous: number) => number), point?: PdfZoomPoint) => {
    const next = typeof value === "function" ? value(scaleRef.current) : value;
    if (next === scaleRef.current) return;
    if (host.current) zoomPdfAtPoint(host.current, pages.current, next, point);
    scaleRef.current = next;
    scaleChangeRef.current(next);
  };
  const currentPageRef = useRef(currentPage); currentPageRef.current = currentPage;
  const scaleRef = useRef(scale);
  scaleRef.current = scale;
  useEffect(() => {
    if (!host.current) return;
    return attachPdfZoomGestures(host.current, () => scaleRef.current, setScale);
  }, []);
  const [renderVersion, setRenderVersion] = useState(0);
  const markerNodes = useRef<HTMLButtonElement[]>([]);
  const renderer = useRef<ReturnType<typeof attachPdfPageRendering> | null>(null);
  useEffect(() => {
    let cancelled = false;
    let loadingTask: PDFDocumentLoadingTask | undefined;
    (async () => {
      const pdfjs = await import("pdfjs-dist");
      pdfjs.GlobalWorkerOptions.workerSrc = "/pdf/pdf.worker.min.mjs";
      if (cancelled || !host.current) return;
      const root = host.current;
      root.replaceChildren(); pages.current = [];
      loadingTask = pdfjs.getDocument(src);
      const pdf = await loadingTask.promise;
      if (cancelled) return;
      const entries: PdfRenderEntry[] = [];
      // Reserve exact page geometry up front so lazy painting never moves later pages.
      for (let number = 1; number <= pdf.numPages; number++) {
        const page = await pdf.getPage(number);
        if (cancelled) return;
        const viewport = page.getViewport({ scale: 1.25 });
        const wrapper = document.createElement("div");
        wrapper.className = "pdf-page"; wrapper.dataset.page = String(number);
        wrapper.style.width = `${viewport.width}px`; wrapper.style.height = `${viewport.height}px`;
        wrapper.style.setProperty("--total-scale-factor", String(viewport.scale));
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 0;
        canvas.style.width = `${viewport.width}px`; canvas.style.height = `${viewport.height}px`;
        wrapper.append(canvas); root.append(wrapper); pages.current.push(wrapper);
        entries.push({ page, wrapper, canvas, loadText: async isCurrent => {
          if (wrapper.querySelector(".pdf-text-layer")) return;
          const textContent = await page.getTextContent();
          if (!isCurrent()) return;
          const textLayer = document.createElement("div"); textLayer.className = "pdf-text-layer";
          const layer = new pdfjs.TextLayer({ textContentSource: textContent, container: textLayer, viewport });
          await layer.render();
          if (!isCurrent()) return;
          textLayer.addEventListener("mouseup", () => {
            const selection = window.getSelection(); const text = selection?.toString().trim();
            const rect = selection?.rangeCount ? selection.getRangeAt(0).getBoundingClientRect() : null;
            const ranges = selection ? captureSourceRanges(root, selection, '.pdf-text-layer') : [];
            const startPage = ranges[0]?.page || number, startWrapper = pages.current[startPage - 1] || wrapper;
            const wrapperRect = startWrapper.getBoundingClientRect();
            if (text && selection) textSelectRef.current(text, startPage, Math.max(8, ((rect?.top ?? wrapperRect.top) - wrapperRect.top) / (wrapperRect.width / startWrapper.offsetWidth)), ranges);
          });
          wrapper.append(textLayer);
        } });
      }
      renderer.current = attachPdfPageRendering(root, entries, scaleRef.current);
      setPageCount(pdf.numPages); setRenderVersion(value => value + 1);
      // Bookmarks are optional; page painting must not wait on their destinations.
      void readPdfOutline(pdf, () => cancelled).then(items => { if (!cancelled) setOutline(items); }).catch(() => {});
    })().catch(error => { if (!cancelled) console.error("PDF viewer failed", error); });
    return () => {
      cancelled = true;
      renderer.current?.dispose(); renderer.current = null;
      void loadingTask?.destroy();
    };
  }, [src]);
  useEffect(() => { renderer.current?.setScale(scale); }, [scale]);
  function scrollToPage(number: number) {
    const root = host.current, page = pages.current[number - 1];
    if (root && page) root.scrollTo({ top: Math.max(0, root.scrollTop + page.getBoundingClientRect().top - root.getBoundingClientRect().top - 12), behavior: "instant" });
  }
  // Restore once when page geometry is ready. Scroll-reported currentPage updates
  // must not feed back into navigation and snap the viewport to a page boundary.
  useEffect(() => { if (renderVersion) scrollToPage(currentPageRef.current); }, [renderVersion]);
  useEffect(() => { if (pageRequest) scrollToPage(pageRequest.page); }, [pageRequest]);
  useEffect(() => {
    markerNodes.current.forEach(node => node.remove());
    markerNodes.current = [];
    for (const marker of markers) {
      const wrapper = pages.current[marker.page - 1];
      if (!marker.active || !wrapper) continue;
      const pin = document.createElement("button");
      pin.dataset.mode = marker.mode || 'quiz';
      pin.className = `pdf-card-marker${marker.open ? " is-open" : ""}`;
      pin.textContent = t.readingRecord.markerSymbol; pin.title = marker.open ? t.readingRecord.close : t.readingRecord.markerTitle;
      pin.setAttribute('aria-label', pin.title); pin.setAttribute('aria-expanded', String(!!marker.open));
      pin.dataset.sourceMarker = String(marker.index);
      pin.addEventListener("click", () => markerClickRef.current?.(marker.index));
      wrapper.append(pin); markerNodes.current.push(pin);
    }
  }, [JSON.stringify(markers), pageCount, t.readingRecord.markerSymbol, t.readingRecord.markerTitle, t.readingRecord.close]);
  useEffect(() => {
    const root = host.current; if (!root) return;
    const visible = new Map<Element, number>();
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) visible.set(entry.target, entry.intersectionRatio);
        else visible.delete(entry.target);
      }
      const page = [...visible].sort((a, b) => b[1] - a[1])[0]?.[0] as HTMLElement | undefined;
      if (page) onPageChange(Number(page.dataset.page));
    }, { root, threshold: [0.2, 0.5, 0.8] });
    pages.current.forEach(page => observer.observe(page));
    return () => observer.disconnect();
  }, [renderVersion, onPageChange]);
  return <div className="pdf-viewer-shell reader-with-outline"><ReaderOutline items={outline} current={currentPage} navigate={page => { scrollToPage(page); onPageChange(page); }}/><div className="reader-content-pane"><div className="pdf-zoom-controls" role="group" aria-label={t.readingRecord.zoom}><button type="button" aria-label={t.readingRecord.decreaseFont} disabled={scale <= .75} onClick={() => setScale((value) => Math.max(.75, value - .25))}>−</button><span>{Math.round(scale * 80)}%</span><button type="button" aria-label={t.readingRecord.increaseFont} disabled={scale >= 2.5} onClick={() => setScale((value) => Math.min(2.5, value + .25))}>＋</button></div><div className="pdf-canvas-viewer" ref={host} style={{ "--pdf-page-zoom": scale / 1.25 } as CSSProperties} aria-label={t.readingRecord.viewerLabel.replace("{count}", String(pageCount))} onMouseDown={(event) => { if (!(event.target as HTMLElement).closest(".pdf-text-layer")) { host.current?.querySelectorAll(".pdf-selection-overlay").forEach((node) => node.remove()); window.getSelection()?.removeAllRanges(); } }} /></div></div>;
}
