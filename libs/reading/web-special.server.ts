import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkMath from 'remark-math';
import remarkRehype from 'remark-rehype';
import rehypeStringify from 'rehype-stringify';
import type { Root } from 'mdast';
import type { Element as HastElement } from 'hast';
import { normalizeWebUrl } from './web-network.server';
import { readingConfig } from '../../config/reading';

const mathNode = (_state: unknown, node: { type: string; value: string }): HastElement => ({ type: 'element', tagName: 'span', properties: { dataReadingMath: 'true' }, children: [{ type: 'text', value: node.type === 'math' ? `$$${node.value}$$` : `$${node.value}$` }] });
const markdown = unified().use(remarkParse).use(remarkMath).use(remarkRehype, { allowDangerousHtml: true, handlers: { math: mathNode, inlineMath: mathNode } }).use(rehypeStringify, { allowDangerousHtml: true });
/** Regenerate only the intermediate DOM; the caller still applies the normal safe block pipeline. */
export function githubMarkdownHtml(document: Document, url: URL): { html: string; imageBase: string } | undefined {
  if (url.hostname !== 'github.com' || !/^\/[^/]+\/[^/]+\/blob\//.test(url.pathname)) return;
  for (const script of document.querySelectorAll('script[type="application/json"]')) try {
    const payload = JSON.parse(script.textContent || '').payload;
    const lines = payload?.['codeViewBlobLayoutRoute.StyledBlob']?.rawLines || payload?.blob?.rawLines;
    if (!Array.isArray(lines) || !lines.length || lines.length > 100000 || !lines.every(line => typeof line === 'string')) continue;
    const source = lines.join('\n');
    if (source.length > readingConfig.maxTextCharacters) continue;
    const tree = markdown.runSync(markdown.parse(source) as Root);
    const base = payload?.codeViewBlobLayoutRoute?.blob?.rawBlobUrl;
    let imageBase = url.href; try { if (typeof base === 'string') imageBase = normalizeWebUrl(base); } catch {}
    return { html: markdown.stringify(tree), imageBase };
  } catch { /* Older GitHub layouts continue through the rendered article fallback. */ }
}

/** Parse a JSON object assigned in an inline script. Never evaluate JavaScript. */
export function assignedJson(source: string, marker: RegExp): unknown {
  const match = marker.exec(source); if (!match) return;
  let start = match.index + match[0].length; while (/\s/.test(source[start] || '') && start < source.length) start++;
  if (source[start] !== '{') return;
  let depth = 0, quoted = false, escaped = false;
  for (let i = start; i < source.length; i++) {
    const ch = source[i];
    if (quoted) { if (escaped) escaped = false; else if (ch === '\\') escaped = true; else if (ch === '"') quoted = false; }
    else if (ch === '"') quoted = true;
    else if (ch === '{') { if (++depth > 100) return; }
    else if (ch === '}' && --depth === 0) { try { return JSON.parse(source.slice(start, i + 1)); } catch { return; } }
  }
}
const escapeHtml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const string = (value: unknown) => typeof value === 'string' ? value.slice(0, 20000) : '';
const record = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
export function sinaTopicHtml(document: Document, url: URL): string | undefined {
  if (url.hostname !== 'news.sina.cn' || !url.pathname.startsWith('/zt_d/')) return;
  for (const script of document.querySelectorAll('script:not([src])')) {
    const json = record(assignedJson(script.textContent || '', /\bwindow\.SM\s*=\s*/));
    const data = record(record(record(json.data).apiRes).data), meta = record(data.meta);
    if (!Array.isArray(data.components) || !string(meta.title)) continue;
    const output = [`<h1>${escapeHtml(string(meta.title))}</h1>`];
    const description = string(meta.description); if (description) output.push(`<p>${escapeHtml(description)}</p>`);
    const seen = new Set<string>();
    const image = (src: unknown) => { if (typeof src === 'string') try { output.push(`<img src="${escapeHtml(normalizeWebUrl(new URL(src, url).href))}"/>`); } catch { /* Unsafe resources are omitted. */ } };
    for (const entry of data.components.slice(0, 100)) {
      const component = record(entry), componentMeta = record(component.meta), type = string(component.type);
      if (type === 'wap_zt_std_theme_head_compose') {
        const head = record(component.data).headData;
        if (Array.isArray(head)) for (const item of head.slice(0, 4)) image(record(item).pic);
      } else if (type === 'wap_zt_std_theme_single_pic') image(componentMeta.pic);
      else if (type === 'wap_zt_std_theme_feed') {
        const title = string(componentMeta.title); if (title) output.push(`<h2>${escapeHtml(title)}</h2>`);
        if (!Array.isArray(component.data)) continue;
        for (const item of component.data.slice(0, 100)) {
          const news = record(item), headline = string(news.title); if (!headline || !string(news.url)) continue;
          let link: string; try { link = normalizeWebUrl(new URL(string(news.url), url).href); } catch { continue; }
          if (seen.has(link)) continue; seen.add(link);
          output.push(`<h3><a href="${escapeHtml(link)}">${escapeHtml(headline)}</a></h3>`);
          const details = [string(news.media), string(news.date), string(news.summary) || string(news.description) || string(news.intro)].filter(Boolean).join(' · ');
          if (details) output.push(`<p>${escapeHtml(details)}</p>`);
          if (Array.isArray(news.pics)) for (const src of news.pics.slice(0, 1)) image(src);
        }
      }
    }
    if (seen.size) return output.join('\n');
  }
}
