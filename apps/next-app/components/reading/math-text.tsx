import { Fragment } from 'react';
import katex from 'katex';

/** Only KaTeX output reaches innerHTML; source HTML remains ordinary React text. */
export function MathText({ text }: { text: string }) {
  const expression = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|(?<![\\\d])\$(?!\s)([^$\n]+?)(?<!\s)\$(?!\d)/g;
  const parts = []; let offset = 0;
  for (const match of text.matchAll(expression)) {
    parts.push(text.slice(offset, match.index));
    const tex = match[1] ?? match[2] ?? match[3] ?? match[4];
    const displayMode = match[1] !== undefined || match[2] !== undefined;
    let html: string | undefined;
    if (tex.length <= 16000) try { html = katex.renderToString(tex, { displayMode, trust: false, throwOnError: false, maxExpand: 1000, maxSize: 20, strict: 'ignore' }); } catch { /* Keep unsupported input readable. */ }
    parts.push(html ? <span key={match.index} className={displayMode ? 'reading-math-display' : undefined} dangerouslySetInnerHTML={{ __html: html }}/> : match[0]);
    offset = match.index! + match[0].length;
  }
  parts.push(text.slice(offset));
  return <Fragment>{parts}</Fragment>;
}
