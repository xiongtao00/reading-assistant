export type PdfZoomPoint = { x: number; y: number };

/** Preserve a point on the actual page, including unscaled padding/page gaps. */
export function zoomPdfAtPoint(root: HTMLElement, pages: readonly HTMLElement[], scale: number, point?: PdfZoomPoint) {
  const bounds = root.getBoundingClientRect();
  const anchor = point ?? { x: bounds.left + root.clientWidth / 2, y: bounds.top + root.clientHeight / 2 };
  // Page rectangles are ordered. Avoid scanning a long book on every wheel event.
  let low = 0, high = pages.length - 1;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (pages[mid].getBoundingClientRect().bottom < anchor.y) low = mid + 1;
    else high = mid;
  }
  const page = pages[low];
  const before = page?.getBoundingClientRect();
  const x = before?.width ? (anchor.x - before.left) / before.width : 0;
  const y = before?.height ? (anchor.y - before.top) / before.height : 0;
  // Apply geometry and compensation together, before React's next paint. This also
  // gives the next event in a rapid pinch the current geometry rather than stale props.
  root.style.setProperty('--pdf-page-zoom', String(scale / 1.25));
  if (!page || !before) return;
  const after = page.getBoundingClientRect();
  root.scrollTo({
    left: root.scrollLeft + after.left + x * after.width - anchor.x,
    top: root.scrollTop + after.top + y * after.height - anchor.y,
    behavior: 'instant',
  });
}
