"use client";
import { useId, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, PanelLeft } from 'lucide-react';
import { useTranslation } from '@/hooks/use-translation';
export type ReaderOutlineItem = { id: string; label: string; level: number; target?: number };
export function ReaderOutline({ items, current, navigate }: { items: ReaderOutlineItem[]; current: number; navigate: (target: number) => void }) {
  const { t } = useTranslation(); const text = t.readingRecord;
  const [open, setOpen] = useState(false), [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const panelId = useId();
  const visible = useMemo(() => {
    let hiddenBelow = Infinity;
    return items.filter(item => {
      if (item.level > hiddenBelow) return false;
      hiddenBelow = collapsed.has(item.id) ? item.level : Infinity;
      return true;
    });
  }, [items, collapsed]);
  const branches = useMemo(() => new Set(items.filter((item, index) => (items[index + 1]?.level || 0) > item.level).map(item => item.id)), [items]);
  const active = visible.filter(item => item.target !== undefined && item.target <= current).at(-1)?.id;
  if (!items.length) return null;
  return <div className={`reader-outline${open ? ' is-open' : ''}`}>
    <button type="button" className="reader-outline-toggle" aria-label={text.contents} aria-expanded={open} aria-controls={panelId} title={text.contents} onClick={() => setOpen(value => !value)}><PanelLeft size={17}/></button>
    {open && <nav id={panelId} className="reader-outline-panel" aria-label={text.contents} onKeyDown={event => { if (event.key === 'Escape') { setOpen(false); event.currentTarget.parentElement?.querySelector<HTMLButtonElement>('.reader-outline-toggle')?.focus(); } }}>
      <strong className="reader-outline-title">{text.contents}</strong>
      <ol>{visible.map(item => {
        const hasChildren = branches.has(item.id);
        return <li key={item.id} style={{ paddingInlineStart: `${Math.min(5, item.level - 1) * 12 + 8}px` }}>
          {hasChildren ? <button type="button" className="reader-outline-branch" aria-label={(collapsed.has(item.id) ? text.expandSection : text.collapseSection).replace('{title}', item.label)} aria-expanded={!collapsed.has(item.id)} onClick={() => setCollapsed(previous => { const next = new Set(previous); if (next.has(item.id)) next.delete(item.id); else next.add(item.id); return next; })}>{collapsed.has(item.id) ? <ChevronRight size={13}/> : <ChevronDown size={13}/>}</button> : <span className="reader-outline-spacer"/>}
          {item.target !== undefined ? <button type="button" className="reader-outline-link" title={item.label} aria-current={item.id === active ? 'location' : undefined} onClick={() => { navigate(item.target!); if (window.matchMedia('(max-width:760px)').matches) setOpen(false); }}>{item.label}</button> : <span className="reader-outline-link">{item.label}</span>}
        </li>;
      })}</ol>
    </nav>}
  </div>;
}
