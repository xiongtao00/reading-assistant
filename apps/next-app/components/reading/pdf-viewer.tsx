"use client";
import { useEffect, useRef, useState } from "react";
import * as pdfjs from "pdfjs-dist";
pdfjs.GlobalWorkerOptions.workerSrc = "/pdf/pdf.worker.min.mjs";
export function PdfViewer({ src, currentPage, onPageChange, onTextSelect, markers = [], onMarkerClick }: { src: string; currentPage: number; onPageChange: (page: number) => void; onTextSelect: (text: string, page: number, top: number) => void; markers?: Array<{ page: number; index: number; top: number; active: boolean }>; onMarkerClick?: (index: number) => void }) {
  const host = useRef<HTMLDivElement>(null); const pages = useRef<HTMLDivElement[]>([]); const [pageCount, setPageCount] = useState(0); const [scale, setScale] = useState(1.25); const markersRef = useRef(markers); const markerClickRef = useRef(onMarkerClick); markersRef.current = markers; markerClickRef.current = onMarkerClick; const textSelectRef = useRef(onTextSelect); textSelectRef.current = onTextSelect;
  useEffect(() => { let cancelled = false; (async () => { if (!host.current) return; host.current.replaceChildren(); pages.current = []; const pdf = await pdfjs.getDocument(src).promise; if (cancelled) return; setPageCount(pdf.numPages); const entries: Array<{ number: number; page: any; wrapper: HTMLDivElement; canvas: HTMLCanvasElement; viewport: any }> = [];
    for (let number = 1; number <= pdf.numPages; number++) { const page = await pdf.getPage(number); const viewport = page.getViewport({ scale }); const wrapper = document.createElement("div"); wrapper.className = "pdf-page"; wrapper.dataset.page = String(number); const canvas = document.createElement("canvas"); canvas.width = viewport.width; canvas.height = viewport.height; entries.push({ number, page, wrapper, canvas, viewport }); host.current.append(wrapper); pages.current.push(wrapper); }
    for (const { number, page, wrapper, canvas, viewport } of entries) { wrapper.append(canvas); const pageMarkers = markersRef.current.filter((marker) => marker.page === number && marker.active); pageMarkers.forEach((marker) => { const pin = document.createElement("button"); pin.className = "pdf-card-marker"; pin.textContent = "♥"; pin.title = "打开问答卡片"; pin.style.top = `${marker.top}px`; pin.addEventListener("click", () => markerClickRef.current?.(marker.index)); wrapper.append(pin); }); await page.render({ canvas, canvasContext: canvas.getContext("2d")!, viewport }).promise; const textContent = await page.getTextContent(); const textLayer = document.createElement("div"); textLayer.className = "pdf-text-layer"; wrapper.append(textLayer); const layer = new pdfjs.TextLayer({ textContentSource: textContent, container: textLayer, viewport }); await layer.render(); textLayer.addEventListener("mouseup", () => { const selection = window.getSelection(); const text = selection?.toString().trim(); const rect = selection?.rangeCount ? selection.getRangeAt(0).getBoundingClientRect() : null; const wrapperRect = wrapper.getBoundingClientRect(); if (text) textSelectRef.current(text, number, Math.max(8, (rect?.top || wrapperRect.top) - wrapperRect.top)); }); }
  })().catch((error) => console.error("PDF viewer failed", error)); return () => { cancelled = true; }; }, [src, scale]);
  useEffect(() => { pages.current[currentPage - 1]?.scrollIntoView({ behavior: "smooth", block: "start" }); }, [currentPage]);
  useEffect(() => {
    pages.current.forEach((wrapper) => {
      wrapper.querySelectorAll(".pdf-card-marker").forEach((node) => node.remove());
      const page = Number(wrapper.dataset.page);
      markers.filter((marker) => marker.page === page && marker.active).forEach((marker, markerIndex) => {
        const pin = document.createElement("button");
        pin.className = "pdf-card-marker";
        pin.textContent = "♥";
        pin.title = "打开问答卡片";
        pin.style.top = `${marker.top}px`;
        pin.addEventListener("click", () => markerClickRef.current?.(marker.index));
        wrapper.append(pin);
      });
    });
  }, [markers, pageCount]);
  useEffect(() => { const root = host.current; if (!root) return; const observer = new IntersectionObserver((entries) => { const visible = entries.filter((entry) => entry.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0]; if (visible) onPageChange(Number((visible.target as HTMLElement).dataset.page)); }, { root, threshold: [0.2, 0.5, 0.8] }); pages.current.forEach((page) => observer.observe(page)); return () => observer.disconnect(); }, [pageCount, onPageChange]);
  return <div className="pdf-viewer-shell"><div className="pdf-zoom-controls"><button onClick={() => setScale((value) => Math.max(.75, value - .25))}>−</button><span>{Math.round(scale * 80)}%</span><button onClick={() => setScale((value) => Math.min(2.5, value + .25))}>＋</button></div><div className="pdf-canvas-viewer" ref={host} aria-label={`PDF 阅读器，共 ${pageCount} 页`} /></div>;
}
