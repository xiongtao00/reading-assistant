"use client";
import { useEffect, type RefObject } from 'react';
import { locateSourceText, type SourceHighlight, type SourceRange } from '@libs/reading/source-highlight';

function textNodes(root: Element): Text[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: node => node.parentElement?.closest('button, script, style') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
  const nodes: Text[] = []; while (walker.nextNode()) nodes.push(walker.currentNode as Text); return nodes;
}
function pageOf(region: HTMLElement) { return Number(region.dataset.paragraph || region.closest<HTMLElement>('[data-page]')?.dataset.page); }
export function captureSourceRanges(root: HTMLElement, selection: Selection, selector: string): SourceRange[] {
  if (!selection.rangeCount || selection.isCollapsed) return [];
  const selected = selection.getRangeAt(0), result: SourceRange[] = [];
  for (const region of root.querySelectorAll<HTMLElement>(selector)) {
    let offset = 0, start: number | undefined, end = 0; const nodes = textNodes(region);
    for (const node of nodes) {
      if (selected.intersectsNode(node)) {
        const from = node === selected.startContainer ? selected.startOffset : 0;
        const to = node === selected.endContainer ? selected.endOffset : node.length;
        if (to > from) { start ??= offset + from; end = offset + to; }
      }
      offset += node.length;
    }
    if (start !== undefined && end > start) result.push({ page: pageOf(region), start, end, text: nodes.map(node => node.data).join('').slice(start, end) });
  }
  return result;
}
function domRange(nodes: Text[], start: number, end: number) {
  const range = document.createRange(); let offset = 0, begun = false;
  for (const node of nodes) {
    if (!begun && start < offset + node.length) { range.setStart(node, start - offset); begun = true; }
    if (begun && end <= offset + node.length) { range.setEnd(node, end - offset); return range; }
    offset += node.length;
  }
}

/** Locate the first visual fragment without splitting or inserting into source text nodes. */
export function sourceStartRect(root: HTMLElement, source: SourceHighlight, selector: string) {
  const regions = [...root.querySelectorAll<HTMLElement>(selector)];
  for (const [index, region] of regions.entries()) {
    if (pageOf(region) !== source.page) continue;
    let nodes = textNodes(region), text = nodes.map(node => node.data).join('');
    let located = locateSourceText(text, source);
    if (!located && source.start === undefined) {
      for (let next = index + 1; next < regions.length && text.length < source.text.length * 2 + 1000; next++) {
        nodes = [...nodes, ...textNodes(regions[next])]; text = nodes.map(node => node.data).join('');
        located = locateSourceText(text, source); if (located) break;
      }
    }
    if (!located) continue;
    const range = domRange(nodes, located.start, located.end);
    const rect = range && [...range.getClientRects()].find(rect => rect.width > 0 && rect.height > 0);
    if (rect) return rect;
  }
}

/** Paint ranges without rewriting content DOM or disturbing native selection, links and PDF.js. */
export function useSourceHighlights(host: RefObject<HTMLDivElement | null>, sources: SourceHighlight[], selector: string, kind: 'question' | 'mark' | 'focus' = 'question', request?: number) {
  const signature = JSON.stringify(sources);
  useEffect(() => {
    const root = host.current;
    const registry = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights;
    const HighlightType = (window as unknown as { Highlight?: new (...ranges: Range[]) => unknown }).Highlight;
    if (!root || !registry || !HighlightType) return;
    // Install through the browser: the bundled CSS compiler predates ::highlight support.
    const style = document.createElement('style');
    style.textContent = kind === 'question'
      ? '::highlight(reading-question) { background-color: transparent; } ::highlight(reading-ask) { background-color: rgba(255, 225, 120, .16); } ::highlight(reading-quiz) { background-color: rgba(150, 195, 255, .16); }'
      : `::highlight(reading-${kind}) { background-color: rgba(128, 195, 151, .2); }`;
    document.head.appendChild(style);
    const entries: SourceHighlight[] = JSON.parse(signature);
    let frame = 0, revealFrame = 0, revealed = false;
    function paint() {
      frame = 0; const ranges: Range[] = [], askRanges: Range[] = [], quizRanges: Range[] = [], seen = new Set<string>();
      const regions = [...root!.querySelectorAll<HTMLElement>(selector)];
      for (const [regionIndex, region] of regions.entries()) {
        const page = pageOf(region), candidates = entries.filter(source => source.page === page);
        if (!candidates.length) continue;
        const nodes = textNodes(region), text = nodes.map(node => node.data).join('');
        for (const source of candidates) {
          let located = locateSourceText(text, source), rangeGroups = [nodes];
          // Older text cards may span paragraphs but only retain their starting paragraph.
          if (!located && source.start === undefined && selector === '[data-paragraph]') {
            let combined = text; rangeGroups = [nodes];
            for (let index = regionIndex + 1; index < regions.length && combined.length < source.text.length * 2 + 1000; index++) {
              const following = textNodes(regions[index]); rangeGroups.push(following);
              combined += following.map(node => node.data).join('');
              located = locateSourceText(combined, source); if (located) break;
            }
          }
          if (!located) continue;
          const key = `${page}:${located.start}:${located.end}:${kind === 'question' ? source.mode || 'quiz' : ''}`; if (seen.has(key)) continue; seen.add(key);
          let offset = 0;
          for (const group of rangeGroups) {
            const length = group.reduce((sum, node) => sum + node.length, 0);
            const start = Math.max(0, located.start - offset), end = Math.min(length, located.end - offset);
            if (end > start) { const range = domRange(group, start, end); if (range) {
                ranges.push(range);
                (source.mode === 'ask' ? askRanges : quizRanges).push(range);
                if (kind === 'focus' && !revealed && source === entries[0]) {
                  revealed = true;
                  revealFrame = requestAnimationFrame(() => { if (root?.isConnected) root.scrollTop += range.getBoundingClientRect().top - root.getBoundingClientRect().top - 24; });
                }
              } }
            offset += length;
          }
        }
      }
      const highlight = new HighlightType!(...ranges);
      (highlight as { priority?: number }).priority = kind === 'focus' ? 2 : kind === 'mark' ? 1 : -1;
      registry!.set(`reading-${kind}`, highlight);
      if (kind === 'question') {
        for (const [name, items] of [['ask', askRanges], ['quiz', quizRanges]] as const) {
          const group = new HighlightType!(...items); (group as { priority?: number }).priority = 0;
          registry!.set(`reading-${name}`, group);
        }
      }
      root!.dataset[`${kind}Highlights`] = String(ranges.length);
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(paint); };
    const observer = new MutationObserver(schedule);
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    paint();
    return () => { observer.disconnect(); style.remove(); cancelAnimationFrame(frame); cancelAnimationFrame(revealFrame); registry.delete(`reading-${kind}`); delete root.dataset[`${kind}Highlights`]; if (kind === 'question') { registry.delete('reading-ask'); registry.delete('reading-quiz'); } };
  }, [host, signature, selector, kind, request]);
}
