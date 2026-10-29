import { githubMarkdownHtml, sinaTopicHtml } from './web-special.server';
import { Readability } from '@mozilla/readability';
import { parseHTML } from 'linkedom';
import { createHash } from 'node:crypto';
import { validateReadableContent, type ReadingBlock, type ReadableContent } from './content';
import { ReadingWebError, normalizeWebUrl } from './web-network.server';
import { readingConfig } from '../../config/reading';
const clean = (value: string) => value.replace(/\s+/g, ' ').trim();
export type WebImageCandidate = { path: string; url: string; inline?: { bytes: Uint8Array; contentType: string } };
export function extractWebArticle(html: string, finalUrl: string): { content: ReadableContent; images: WebImageCandidate[] } {
  let elementCount = 0;
  for (const _ of html.matchAll(/<[a-zA-Z][^>]*>/g)) if (++elementCount > 60000) throw new ReadingWebError('web_too_large');
  const { document } = parseHTML(html);
  if (document.querySelectorAll('*').length > 60000) throw new ReadingWebError('web_too_large');
  const base = document.querySelector('base[href]')?.getAttribute('href');
  let baseUrl = finalUrl;
  try { if (base) baseUrl = normalizeWebUrl(new URL(base, finalUrl).href); } catch { /* Ignore unsafe base URLs. */ }
  Object.defineProperty(document, 'documentURI', { value: finalUrl });
  Object.defineProperty(document, 'baseURI', { value: baseUrl });
  const location = new URL(finalUrl);
  const wechat = location.hostname === 'mp.weixin.qq.com';
  if ((wechat && /\/(?:mp\/)?(?:wappoc_appmsgcaptcha|verify|captcha)/i.test(location.pathname)) ||
      (wechat && !document.querySelector('#js_content') && /当前环境异常|完成验证后|访问过于频繁/.test(document.body.textContent || ''))) throw new ReadingWebError('access_restricted');
  const wechatContent = wechat ? document.querySelector('#js_content') : null;
  if (wechatContent) {
    const article = document.createElement('article'); article.className = 'markdown-body';
    const heading = document.createElement('h1'); heading.textContent = document.querySelector('#activity-name')?.textContent?.trim() || document.title;
    article.appendChild(heading);
    const body = wechatContent.cloneNode(true) as Element;
    body.removeAttribute('style'); body.removeAttribute('hidden'); body.removeAttribute('aria-hidden');
    article.appendChild(body); document.body.replaceChildren(article);
  }
  const recoveredMarkdown = githubMarkdownHtml(document as unknown as Document, location);
  const topic = sinaTopicHtml(document as unknown as Document, location);
  if (recoveredMarkdown !== undefined || topic !== undefined) {
    const article = document.createElement('article'); article.className = 'markdown-body';
    article.innerHTML = recoveredMarkdown?.html ?? topic!;
    if (topic !== undefined) document.body.replaceChildren(article);
    else { const existing = document.querySelector('article.markdown-body'); if (existing) existing.replaceWith(article); else document.body.replaceChildren(article); }
  }
  if (document.querySelectorAll('*').length > 60000) throw new ReadingWebError('web_too_large');
  const imageBaseUrl = recoveredMarkdown?.imageBase || baseUrl;
  if (wechat) for (const frame of document.querySelectorAll('iframe.video_iframe, mp-video')) {
    const id = frame.getAttribute('data-mpvid') || frame.getAttribute('vid') || '';
    if (!/^wxv_[\w-]{1,80}$/.test(id)) continue;
    const placeholder = document.createElement('div'); placeholder.setAttribute('data-reading-video', id);
    const ratio = Number(frame.getAttribute('data-ratio'));
    placeholder.setAttribute('data-video-ratio', String(ratio > .1 && ratio < 10 ? 1 / ratio : 16 / 9));
    try {
      const cover = frame.getAttribute('data-cover');
      if (cover) { const img = document.createElement('img'); img.setAttribute('src', decodeURIComponent(cover)); placeholder.appendChild(img); }
    } catch { /* A missing cover does not prevent video playback. */ }
    frame.replaceWith(placeholder);
  }
  // Preserve TeX before removing scripts, SVG renderings and hidden accessibility copies.
  for (const node of document.querySelectorAll('math-renderer, .katex, script[type^="math/tex"], math, mjx-container')) {
    if (!node.parentNode || node.closest('[data-reading-math]')) continue;
    const annotation = node.querySelector('annotation[encoding="application/x-tex"]');
    const tex = node.getAttribute('data-math') || node.getAttribute('data-latex') || annotation?.textContent ||
      (node.tagName === 'SCRIPT' ? node.textContent : null) ||
      node.querySelector('[data-latex]')?.getAttribute('data-latex') ||
      node.querySelector('img[alt]')?.getAttribute('alt') ||
      (node.tagName === 'MATH-RENDERER' ? node.textContent : null);
    if (!tex?.trim() || tex.length > 16000) continue;
    const display = tex.trim().startsWith('$$') || tex.trim().startsWith('\\[') || node.classList.contains('js-display-math') || node.getAttribute('display') === 'block' || node.getAttribute('data-type') === 'display' ||
      node.getAttribute('data-inline') === 'false' || node.getAttribute('type')?.includes('mode=display') || node.parentElement?.classList.contains('katex-display');
    const replacement = document.createElement('span');
    replacement.setAttribute('data-reading-math', 'true');
    const source = tex.trim().replace(/^(?:\$\$([\s\S]*)\$\$|\$([\s\S]*)\$|\\\(([\s\S]*)\\\)|\\\[([\s\S]*)\\\])$/, (_, a, b, c, d) => a ?? b ?? c ?? d);
    replacement.textContent = display ? ` $$${source}$$ ` : ` $${source}$ `;
    node.replaceWith(replacement);
  }
  // Convert common lazy image attributes before Readability removes them. No DOM networking or scripts.
  for (const img of document.querySelectorAll('img')) {
    const lazySource = img.getAttribute('data-src') || img.getAttribute('data-original') || img.getAttribute('data-lazy-src');
    const srcset = img.getAttribute('data-srcset') || img.getAttribute('srcset') || img.closest('picture')?.querySelector('source[srcset]')?.getAttribute('srcset');
    const candidate = lazySource || srcset?.split(',')[0]?.trim().split(/\s+/)[0] || img.getAttribute('src');
    if (candidate) { try { img.setAttribute('src', candidate.startsWith('data:image/') ? candidate : normalizeWebUrl(new URL(candidate, imageBaseUrl).href)); } catch { img.removeAttribute('src'); } }
    else img.removeAttribute('src');
    img.removeAttribute('srcset');
  }
  for (const node of document.querySelectorAll('script,style,iframe,object,embed,form,nav,aside,footer,[hidden],[aria-hidden="true"],.advertisement,.ads,[role="navigation"]')) node.remove();
  // GitHub already provides an explicit rendered Markdown article. Readability's
  // heuristics discard its short markdown-heading wrappers (including all headings).
  const markdownArticle = topic !== undefined || wechatContent ? document.querySelector('article.markdown-body') : location.hostname === 'github.com' && /^\/[^/]+\/[^/]+\/blob\//.test(location.pathname)
    ? document.querySelector('article.markdown-body') : null;
  const article = markdownArticle ? {
    content: markdownArticle.outerHTML,
    textContent: markdownArticle.textContent,
    title: markdownArticle.querySelector('h1')?.textContent || document.querySelector('title')?.textContent,
  } : new Readability(document as unknown as Document, { charThreshold: 80, maxElemsToParse: 60000, keepClasses: false }).parse();
  if (!article?.content || clean(article.textContent || '').length < 40) throw new ReadingWebError('no_article');
  const root = parseHTML(`<html><body>${article.content}</body></html>`).document.body;
  const blocks: ReadingBlock[] = [], imageMap = new Map<string, WebImageCandidate>();
  function image(element: Element) {
    let url: string, inline: WebImageCandidate['inline'];
    const source = element.getAttribute('src');
    if (!source) return undefined;
    if (source.startsWith('data:')) {
      if (source.length > Math.ceil(readingConfig.web.maxImageBytes * 4 / 3) + 128) return undefined;
      const match = /^data:(image\/(?:png|jpeg|gif|webp|avif|svg\+xml));base64,([a-zA-Z0-9+/]+={0,2})$/.exec(source);
      if (!match) return undefined;
      const bytes = Buffer.from(match[2], 'base64');
      if (!bytes.length || bytes.length > readingConfig.web.maxImageBytes) return undefined;
      url = source; inline = { bytes, contentType: match[1] };
    } else try { url = normalizeWebUrl(new URL(source, imageBaseUrl).href); } catch { return undefined; }
    const path = createHash('sha256').update(url).digest('hex');
    if (!imageMap.has(path) && imageMap.size < readingConfig.web.maxImages) imageMap.set(path, { path, url, ...(inline ? { inline } : {}) });
    return { src: `reading-asset:${path}`, alt: element.getAttribute('alt') || '' };
  }
  const visibleText = (node: Node): string => {
    if (node.nodeType === 3) return node.textContent || '';
    const element = node as Element;
    if (['SCRIPT','STYLE','IFRAME','OBJECT','FORM','SVG','MATH'].includes(element.tagName)) return '';
    if (element.tagName === 'BR') return '\n';
    if (element.tagName === 'IMG') return '';
    return [...node.childNodes].map(visibleText).join('');
  };
  const video = (element: Element) => {
    const cover = element.querySelector('img');
    return { provider: 'wechat' as const, id: element.getAttribute('data-reading-video')!, aspectRatio: Number(element.getAttribute('data-video-ratio')) || 16 / 9, ...(cover ? { poster: image(cover) } : {}) };
  };
  let tableIndex = 0;
  function table(element: Element) {
    const id = `web-table-${++tableIndex}`;
    for (const row of [...element.querySelectorAll('tr')].filter(row => row.closest('table') === element)) {
      const cells = [...row.children].filter(cell => ['TD','TH'].includes(cell.tagName)).map(cell => ({
        text: clean(visibleText(cell)), header: cell.tagName === 'TH',
        colSpan: Math.min(1000, Math.max(1, Number.parseInt(cell.getAttribute('colspan') || '1') || 1)),
        rowSpan: Math.min(1000, Math.max(1, Number.parseInt(cell.getAttribute('rowspan') || '1') || 1)),
        videos: wechat ? [...cell.querySelectorAll('[data-reading-video]')].map(video) : [],
        images: [...cell.querySelectorAll('img')].filter(img => !img.closest('[data-reading-video]')).map(image).filter((value): value is NonNullable<typeof value> => !!value),
      }));
      if (cells.length) blocks.push({ id: '', text: cells.map(cell => cell.text).join('\t'), kind: 'paragraph', table: { id, cells } });
    }
  }
  function walk(node: Node) {
    if (node.nodeType === 3) { const text = clean(node.textContent || ''); if (text) blocks.push({ id: '', kind: 'paragraph', text }); return; }
    if (node.nodeType !== 1) return;
    const element = node as Element, tag = element.tagName;
    if (['SCRIPT','STYLE','IFRAME','OBJECT','FORM','SVG','MATH','NOSCRIPT'].includes(tag)) return;
    if (element.hasAttribute('data-reading-math')) { const text = clean(visibleText(element)); if (text) blocks.push({ id: '', kind: 'paragraph', text }); return; }
    if (wechat && element.hasAttribute('data-reading-video')) {
      blocks.push({ id: '', kind: 'video', text: '', video: video(element) }); return;
    }
    if (tag === 'TABLE') { table(element); return; }
    if (tag === 'IMG') { const picture = image(element); if (picture) blocks.push({ id: '', kind: 'image', text: '', image: picture }); return; }
    if (/^H[1-6]$/.test(tag) || ['P','PRE','LI','BLOCKQUOTE','FIGCAPTION'].includes(tag)) {
      let pending = '';
      let links: Array<{ start: number; end: number; url: string }> = [];
      const headingLink = /^H/.test(tag) ? element.querySelector('a[href]')?.getAttribute('href') : undefined;
      let link: string | undefined; if (headingLink && !headingLink.startsWith('#')) try { link = normalizeWebUrl(new URL(headingLink, baseUrl).href); } catch {}
      const flush = () => { const text = tag === 'PRE' ? pending.trim() : clean(pending); if (text) blocks.push({ id: '', kind: /^H/.test(tag) ? 'heading' : tag === 'PRE' ? 'code' : 'paragraph', text: (tag === 'LI' ? '• ' : '') + text, ...(links.length ? { links: links.map(item => ({ ...item, start: clean(pending.slice(0, item.start) + 'x').length - 1 + (tag === 'LI' ? 2 : 0), end: clean(pending.slice(0, item.end)).length + (tag === 'LI' ? 2 : 0) })) } : {}), ...(/^H/.test(tag) ? { level: Number(tag[1]), ...(link ? { link } : {}) } : {}) }); pending = ''; links = []; };
      const inline = (child: Node) => { if ((child as Element).tagName === 'IMG' || (child as Element).hasAttribute?.('data-reading-video')) { flush(); walk(child); } else if (child.nodeType === 3 || (child as Element).tagName === 'BR') pending += visibleText(child); else {
        const start = pending.length;
        for (const item of child.childNodes) inline(item);
        if ((child as Element).tagName === 'A' && !/^H/.test(tag) && tag !== 'PRE' && pending.length > start) {
          const href = (child as Element).getAttribute('href');
          if (href && !href.startsWith('#')) try { links.push({ start, end: pending.length, url: normalizeWebUrl(new URL(href, baseUrl).href) }); } catch { /* Keep unsafe links as plain text. */ }
        }
      } };
      for (const child of element.childNodes) inline(child); flush();
    } else for (const child of element.childNodes) walk(child);
  }
  for (const node of root.childNodes) walk(node);
  const title = clean(article.title || new URL(finalUrl).hostname);
  return { content: validateReadableContent({ title, blocks }), images: [...imageMap.values()] };
}
