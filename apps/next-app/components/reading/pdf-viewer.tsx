"use client";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useTranslation } from "@/hooks/use-translation";
import { attachPdfZoomGestures } from "./pdf-gestures";
import type { PDFPageProxy, RenderTask, PDFDocumentLoadingTask } from "pdfjs-dist";

export function PdfViewer({ src, currentPage, scale, pageRequest, onScaleChange, onPageChange, onTextSelect, markers = [], onMarkerClick }: { src: string; currentPage: number; scale: number; pageRequest?: { page: number; request: number }; onScaleChange: (scale: number) => void; onPageChange: (page: number) => void; onTextSelect: (text: string, page: number, top: number) => void; markers?: Array<{ page: number; index: number; top: number; active: boolean; open?: boolean }>; onMarkerClick?: (index: number) => void }) {
  const host = useRef<HTMLDivElement>(null); const pages = useRef<HTMLDivElement[]>([]); const [pageCount, setPageCount] = useState(0); const markersRef = useRef(markers); const markerClickRef = useRef(onMarkerClick); markersRef.current = markers; markerClickRef.current = onMarkerClick; const textSelectRef = useRef(onTextSelect); textSelectRef.current = onTextSelect;
  const { t } = useTranslation();
  const scaleChangeRef = useRef(onScaleChange); scaleChangeRef.current = onScaleChange;
  const setScale = (value: number | ((previous: number) => number)) => {
    const next = typeof value === "function" ? value(scaleRef.current) : value;
    scaleRef.current = next;
    scaleChangeRef.current(next);
  };
  const currentPageRef = useRef(currentPage); currentPageRef.current = currentPage;
  const scaleRef = useRef(scale);
  scaleRef.current = scale;
  useEffect(() => {
    if (!host.current) return;
    return attachPdfZoomGestures(host.current, () => scaleRef.current, (value) => {
      scaleRef.current = value;
      setScale(value);
    });
  }, []);
  const [renderVersion, setRenderVersion] = useState(0);
  const renderEntries = useRef<Array<{ page: PDFPageProxy; canvas: HTMLCanvasElement }>>([]);
  const renderTasks = useRef<RenderTask[]>([]);
  useEffect(() => { let cancelled = false; let loadingTask: PDFDocumentLoadingTask | undefined; (async () => { if (!host.current) return; const pdfjs = await import("pdfjs-dist"); pdfjs.GlobalWorkerOptions.workerSrc = "/pdf/pdf.worker.min.mjs"; if (cancelled || !host.current) return; host.current.replaceChildren(); pages.current = []; renderEntries.current = []; loadingTask = pdfjs.getDocument(src); const pdf = await loadingTask.promise; if (cancelled) return; const entries: Array<{ number: number; page: any; wrapper: HTMLDivElement; canvas: HTMLCanvasElement; viewport: any }> = [];
    for (let number = 1; number <= pdf.numPages; number++) { const page = await pdf.getPage(number); if (cancelled || !host.current) return; const viewport = page.getViewport({ scale: 1.25 }); const wrapper = document.createElement("div"); wrapper.className = "pdf-page"; wrapper.dataset.page = String(number); wrapper.style.width = `${viewport.width}px`; wrapper.style.height = `${viewport.height}px`; wrapper.style.setProperty("--total-scale-factor", String(viewport.scale)); const canvas = document.createElement("canvas"); canvas.style.width = `${viewport.width}px`; canvas.style.height = `${viewport.height}px`; renderEntries.current.push({ page, canvas }); entries.push({ number, page, wrapper, canvas, viewport }); host.current.append(wrapper); pages.current.push(wrapper); }
    setPageCount(pdf.numPages); setRenderVersion((value) => value + 1);
    for (const { number, page, wrapper, canvas, viewport } of entries) { wrapper.append(canvas); const pageMarkers = markersRef.current.filter((marker) => marker.page === number && marker.active); pageMarkers.forEach((marker) => { const pin = document.createElement("button"); pin.className = `pdf-card-marker${marker.open ? " is-open" : ""}`; pin.textContent = "♥"; pin.title = t.readingRecord.markerTitle; pin.style.top = `${marker.top}px`; pin.addEventListener("click", () => markerClickRef.current?.(marker.index)); wrapper.append(pin); }); const textContent = await page.getTextContent(); if (cancelled) return; const textLayer = document.createElement("div"); textLayer.className = "pdf-text-layer"; wrapper.append(textLayer); const layer = new pdfjs.TextLayer({ textContentSource: textContent, container: textLayer, viewport }); await layer.render(); textLayer.addEventListener("mouseup", () => { const selection = window.getSelection(); const text = selection?.toString().trim(); const rect = selection?.rangeCount ? selection.getRangeAt(0).getBoundingClientRect() : null; const wrapperRect = wrapper.getBoundingClientRect(); if (text) textSelectRef.current(text, number, Math.max(8, ((rect?.top ?? wrapperRect.top) - wrapperRect.top) / (wrapperRect.width / wrapper.offsetWidth))); }); }
  })().catch((error) => { if (!cancelled) console.error("PDF viewer failed", error); }); return () => { cancelled = true; renderTasks.current.forEach((task) => task.cancel()); void loadingTask?.destroy(); }; }, [src]);
  useEffect(() => {
    // CSS zoom keeps selection geometry stable; redraw the bitmap at its displayed
    // resolution so zooming never stretches a low-resolution canvas.
    renderTasks.current.forEach((task) => task.cancel());
    const tasks = renderEntries.current.map(({ page, canvas }) => {
      const viewport = page.getViewport({ scale: 1.25 });
      const outputScale = (window.devicePixelRatio || 1) * scale / 1.25;
      canvas.width = Math.ceil(viewport.width * outputScale);
      canvas.height = Math.ceil(viewport.height * outputScale);
      const task = page.render({
        canvas, canvasContext: canvas.getContext("2d")!, viewport,
        transform: [outputScale, 0, 0, outputScale, 0, 0],
      });
      void task.promise.catch((error) => {
        if (error.name !== "RenderingCancelledException") console.error("PDF page render failed", error);
      });
      return task;
    });
    renderTasks.current = tasks;
    return () => tasks.forEach((task) => task.cancel());
  }, [scale, renderVersion]);
  function scrollToPage(number: number) {
    const root = host.current, page = pages.current[number - 1];
    if (root && page) root.scrollTo({ top: Math.max(0, root.scrollTop + page.getBoundingClientRect().top - root.getBoundingClientRect().top - 12), behavior: "instant" });
  }
  // Restore once when page geometry is ready. Scroll-reported currentPage updates
  // must not feed back into navigation and snap the viewport to a page boundary.
  useEffect(() => { if (renderVersion) scrollToPage(currentPageRef.current); }, [renderVersion]);
  useEffect(() => { if (pageRequest) scrollToPage(pageRequest.page); }, [pageRequest]);
  useEffect(() => {
    pages.current.forEach((wrapper) => {
      wrapper.querySelectorAll(".pdf-card-marker").forEach((node) => node.remove());
      const page = Number(wrapper.dataset.page);
      markers.filter((marker) => marker.page === page && marker.active).forEach((marker, markerIndex) => {
        const pin = document.createElement("button");
        pin.className = `pdf-card-marker${marker.open ? " is-open" : ""}`;
        pin.textContent = "♥";
        pin.title = t.readingRecord.markerTitle;
        pin.style.top = `${marker.top}px`;
        pin.addEventListener("click", () => markerClickRef.current?.(marker.index));
        wrapper.append(pin);
      });
    });
  }, [markers, pageCount]);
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
  return <div className="pdf-viewer-shell"><div className="pdf-zoom-controls"><button onClick={() => setScale((value) => Math.max(.75, value - .25))}>−</button><span>{Math.round(scale * 80)}%</span><button onClick={() => setScale((value) => Math.min(2.5, value + .25))}>＋</button></div><div className="pdf-canvas-viewer" ref={host} style={{ "--pdf-page-zoom": scale / 1.25 } as CSSProperties} aria-label={t.readingRecord.viewerLabel.replace("{count}", String(pageCount))} onMouseDown={(event) => { if (!(event.target as HTMLElement).closest(".pdf-text-layer")) { host.current?.querySelectorAll(".pdf-selection-overlay").forEach((node) => node.remove()); window.getSelection()?.removeAllRanges(); } }} /></div>;
}
