"use client";
import { useEffect, type RefObject } from 'react';
import type { SourceHighlight } from '@libs/reading/source-highlight';
import { sourceStartRect } from './source-highlights';
export function useSourceMarkerPositions(host: RefObject<HTMLDivElement | null>, markers: Array<{ index: number; source: SourceHighlight; active: boolean }>, selector: string) {
  const signature = JSON.stringify(markers.map(({ index, source, active }) => ({ index, source, active })));
  useEffect(() => {
    const root = host.current; if (!root) return;
    const entries: Array<{ index: number; source: SourceHighlight; active: boolean }> = JSON.parse(signature);
    let frame = 0;
    const observed = new WeakSet<Element>();
    const resize = new ResizeObserver(schedule);
    function paint() {
      frame = 0;
      for (const element of [root!, ...root!.querySelectorAll('.text-reader-document,.pdf-page')]) {
        if (!observed.has(element)) { observed.add(element); resize.observe(element); }
      }
      const anchors = new Map<string, DOMRect | undefined>();
      const occupied = new Map<HTMLElement, Array<{ x: number; y: number }>>();
      for (const marker of entries) {
        if (!marker.active) continue;
        const button = root!.querySelector<HTMLElement>(`[data-source-marker="${marker.index}"]`);
        if (!button) continue;
        const key = JSON.stringify(marker.source);
        if (!anchors.has(key)) anchors.set(key, sourceStartRect(root!, marker.source, selector));
        const rect = anchors.get(key), parent = button.offsetParent as HTMLElement | null;
        if (!rect || !parent) { button.style.visibility = 'hidden'; continue; }
        const bounds = parent.getBoundingClientRect(), scale = bounds.width / parent.offsetWidth || 1;
        const width = button.offsetWidth, height = button.offsetHeight;
        let x = Math.max(0, Math.min(parent.clientWidth - width, (rect.left - bounds.left) / scale - parent.clientLeft + parent.scrollLeft));
        let y = (rect.top - bounds.top) / scale - parent.clientTop + parent.scrollTop - height - 2;
        const placed = occupied.get(parent) || [];
        while (placed.some(point => Math.abs(point.x - x) < width + 2 && Math.abs(point.y - y) < height + 2)) {
          if (x + width * 2 + 4 <= parent.clientWidth) x += width + 3;
          else { x = Math.max(0, (rect.left - bounds.left) / scale - parent.clientLeft + parent.scrollLeft); y -= height + 3; }
        }
        placed.push({ x, y }); occupied.set(parent, placed);
        button.style.left = `${x}px`; button.style.top = `${y}px`; button.style.visibility = 'visible';
      }
    }
    function schedule() { if (!frame) frame = requestAnimationFrame(paint); }
    const mutations = new MutationObserver(schedule);
    mutations.observe(root, { childList: true, subtree: true, characterData: true });
    const tableScroll = (event: Event) => { if ((event.target as Element).classList?.contains('text-reader-table')) schedule(); };
    root.addEventListener('scroll', tableScroll, true);
    document.fonts.addEventListener('loadingdone', schedule);
    paint();
    return () => { resize.disconnect(); mutations.disconnect(); root.removeEventListener('scroll', tableScroll, true); document.fonts.removeEventListener('loadingdone', schedule); cancelAnimationFrame(frame); };
  }, [host, signature, selector]);
}
