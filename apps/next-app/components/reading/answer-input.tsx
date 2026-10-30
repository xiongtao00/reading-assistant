"use client";
import { useLayoutEffect, useRef } from 'react';
export function AnswerInput({ value, disabled, placeholder, onChange, onBlur }: { value: string; disabled: boolean; placeholder: string; onChange: (value: string) => void; onBlur: () => void }) {
  const input = useRef<HTMLTextAreaElement>(null);
  const fit = () => {
    const element = input.current; if (!element) return;
    const line = parseFloat(getComputedStyle(element).lineHeight);
    element.style.height = '0px';
    element.style.height = `${Math.min(Math.ceil(line * 5), Math.max(Math.ceil(line), element.scrollHeight))}px`;
  };
  useLayoutEffect(fit, [value]);
  useLayoutEffect(() => {
    const element = input.current!; let width = element.clientWidth, disposed = false;
    const observer = new ResizeObserver(() => { if (element.clientWidth !== width) { width = element.clientWidth; fit(); } });
    observer.observe(element);
    void document.fonts.ready.then(() => { if (!disposed) fit(); });
    return () => { disposed = true; observer.disconnect(); };
  }, []);
  return <textarea ref={input} rows={1} className="card-answer" aria-label={placeholder} placeholder={placeholder} disabled={disabled} value={value} onChange={event => onChange(event.target.value)} onBlur={onBlur}/>;
}
