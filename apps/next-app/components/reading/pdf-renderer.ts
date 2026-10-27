import type { PDFPageProxy, RenderTask } from 'pdfjs-dist';

export type PdfRenderEntry = {
  page: PDFPageProxy;
  wrapper: HTMLDivElement;
  canvas: HTMLCanvasElement;
  loadText: (isCurrent: () => boolean) => Promise<void>;
};

/** Keep raster work and bitmap memory proportional to the viewport, not the book. */
export function attachPdfPageRendering(root: HTMLElement, entries: PdfRenderEntry[], initialScale: number) {
  const near = new Set<PdfRenderEntry>();
  const byElement = new Map<Element, PdfRenderEntry>(entries.map(entry => [entry.wrapper, entry]));
  const completed = new Map<PdfRenderEntry, number>();
  const running = new Map<PdfRenderEntry, { task?: RenderTask; cancelled: boolean }>();
  let scale = initialScale, disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function cancel(entry: PdfRenderEntry) {
    const job = running.get(entry);
    if (job) { job.cancelled = true; job.task?.cancel(); }
  }
  function release(entry: PdfRenderEntry) {
    cancel(entry);
    completed.delete(entry);
    entry.canvas.width = entry.canvas.height = 0;
    delete entry.canvas.dataset.renderScale;
    entry.wrapper.querySelector('.pdf-text-layer')?.remove();
    if (!running.has(entry)) entry.page.cleanup();
  }
  async function render(entry: PdfRenderEntry) {
    const job: { task?: RenderTask; cancelled: boolean } = { cancelled: false };
    running.set(entry, job);
    const targetScale = scale;
    const isCurrent = () => !disposed && !job.cancelled && near.has(entry);
    // Render offscreen so cancelled/replaced zoom work never blanks the old image.
    const buffer = document.createElement('canvas');
    try {
      const viewport = entry.page.getViewport({ scale: 1.25 });
      const outputScale = (window.devicePixelRatio || 1) * targetScale / 1.25;
      buffer.width = Math.ceil(viewport.width * outputScale);
      buffer.height = Math.ceil(viewport.height * outputScale);
      job.task = entry.page.render({ canvas: buffer, canvasContext: buffer.getContext('2d')!, viewport,
        transform: [outputScale, 0, 0, outputScale, 0, 0] });
      await job.task.promise;
      if (!isCurrent()) return;
      entry.canvas.width = buffer.width; entry.canvas.height = buffer.height;
      entry.canvas.getContext('2d')!.drawImage(buffer, 0, 0);
      entry.canvas.dataset.renderScale = String(targetScale);
      await entry.loadText(isCurrent);
      if (isCurrent()) completed.set(entry, targetScale);
    } catch (error) {
      if (isCurrent() && (error as Error).name !== 'RenderingCancelledException') {
        console.error('PDF page render failed', error);
        // Retry after a viewport/zoom change rather than spinning on a bad page.
        completed.set(entry, targetScale);
      }
    } finally {
      buffer.width = buffer.height = 0;
      running.delete(entry);
      if (!disposed && !near.has(entry)) entry.page.cleanup();
      pump();
    }
  }
  function pump() {
    if (disposed || timer) return;
    const bounds = root.getBoundingClientRect();
    const candidates = [...near].filter(entry => !running.has(entry) && completed.get(entry) !== scale);
    // Visible pages before the one-screen lookahead; at most two PDF.js jobs at once.
    candidates.sort((a, b) => {
      const distance = (entry: PdfRenderEntry) => {
        const rect = entry.wrapper.getBoundingClientRect();
        return Math.max(bounds.top - rect.bottom, rect.top - bounds.bottom, 0);
      };
      return distance(a) - distance(b);
    });
    for (const entry of candidates) {
      if (running.size >= 2) break;
      void render(entry);
    }
  }
  const observer = new IntersectionObserver(changes => {
    for (const change of changes) {
      const entry = byElement.get(change.target)!;
      if (change.isIntersecting) near.add(entry);
      else { near.delete(entry); release(entry); }
    }
    pump();
  }, { root, rootMargin: '100% 0px' });
  entries.forEach(entry => observer.observe(entry.wrapper));
  return {
    setScale(value: number) {
      if (scale === value || disposed) return;
      scale = value;
      running.forEach((_, entry) => cancel(entry));
      clearTimeout(timer);
      // CSS zoom responds immediately; defer only expensive high-resolution work.
      timer = setTimeout(() => { timer = undefined; pump(); }, 120);
    },
    dispose() {
      disposed = true;
      clearTimeout(timer);
      observer.disconnect();
      entries.forEach(release);
      near.clear();
    },
  };
}
