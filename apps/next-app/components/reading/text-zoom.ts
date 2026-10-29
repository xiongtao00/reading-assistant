import type { ReaderZoomPoint } from './reader-gestures';

/** Scale a stable text layout, preserving the content point under the pointer. */
export function zoomTextAtPoint(root: HTMLElement, scale: number, point?: ReaderZoomPoint) {
  const article = root.querySelector<HTMLElement>('.text-reader-document');
  const canvas = root.querySelector<HTMLElement>('.text-reader-zoom-canvas');
  if (!article || !canvas) return;
  const bounds = root.getBoundingClientRect();
  const target = point && point.x >= bounds.left && point.x <= bounds.left + root.clientWidth && point.y >= bounds.top && point.y <= bounds.top + root.clientHeight
    ? point : { x: bounds.left + root.clientWidth / 2, y: bounds.top + root.clientHeight / 2 };
  const element = document.elementsFromPoint(target.x, target.y).find(element => article.contains(element));
  const block = element?.closest<HTMLElement>('[data-paragraph],.text-reader-block') || article;
  const before = block.getBoundingClientRect();
  const x = before.width ? (target.x - before.left) / before.width : 0;
  const y = before.height ? (target.y - before.top) / before.height : 0;
  const factor = scale / 1.25;
  canvas.style.width = `${Math.max(root.clientWidth, root.clientWidth * factor)}px`;
  article.style.width = `${Math.min(780, root.clientWidth)}px`;
  article.style.zoom = String(factor);
  const after = block.getBoundingClientRect();
  root.scrollTo({ left: root.scrollLeft + after.left + x * after.width - target.x, top: root.scrollTop + after.top + y * after.height - target.y, behavior: 'instant' });
}
