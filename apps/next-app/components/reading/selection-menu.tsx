"use client";
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from '@/hooks/use-translation';
export function SelectionMenu({ point, marked, busy, dismiss, action }: { point: { x: number; y: number }; marked: boolean; busy: boolean; dismiss: () => void; action: (value: 'mark' | 'ask' | 'quiz') => void }) {
  const { t } = useTranslation(), root = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: point.x, top: point.y + 10 });
  useLayoutEffect(() => {
    const rect = root.current!.getBoundingClientRect();
    setPosition({ left: Math.max(8, Math.min(point.x, innerWidth - rect.width - 8)), top: Math.max(8, Math.min(innerHeight - rect.height - 8, point.y + rect.height + 10 < innerHeight ? point.y + 10 : point.y - rect.height - 10)) });
    root.current?.querySelector('button')?.focus({ preventScroll: true });
  }, [point.x, point.y]);
  useEffect(() => {
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) dismiss(); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); dismiss(); } };
    window.addEventListener('pointerdown', outside); window.addEventListener('keydown', escape);
    window.addEventListener('resize', dismiss); window.addEventListener('scroll', dismiss, true);
    return () => { window.removeEventListener('pointerdown', outside); window.removeEventListener('keydown', escape); window.removeEventListener('resize', dismiss); window.removeEventListener('scroll', dismiss, true); };
  }, [dismiss]);
  const text = t.readingRecord;
  return createPortal(<div ref={root} className="reading-selection-menu" data-testid="reading-selection-menu" role="menu" aria-label={text.selectionActions} style={position} onMouseDown={event => event.preventDefault()} onKeyDown={event => {
    if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault(); const items = [...root.current!.querySelectorAll('button')]; const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + (['ArrowDown', 'ArrowRight'].includes(event.key) ? 1 : -1) + items.length) % items.length;
    items[next]?.focus();
  }}>
    <button type="button" role="menuitem" disabled={busy} onClick={() => action('mark')}>{marked ? text.unmark : text.mark}</button>
    <button type="button" role="menuitem" disabled={busy} onClick={() => action('ask')}>{text.askAI}</button>
    <button type="button" role="menuitem" data-testid="reading-quiz-action" disabled={busy} onClick={() => action('quiz')}>{text.beAsked}</button>
  </div>, document.body);
}
