import { describe, expect, it, vi } from 'vitest';
import { extractWebArticle } from '../libs/reading/web-parser.server';
import { isPublicAddress, normalizeWebUrl, fetchPublicUrl } from '../libs/reading/web-network.server';
import { readingWebHtml } from './e2e/fixtures/reading-web';
import { lookup } from 'node:dns/promises';
vi.mock('node:dns/promises', () => ({ lookup: vi.fn() }));
describe('public website fetch boundary', () => {
  it('normalizes URLs but rejects private, reserved, credentialed and unsafe targets', () => {
    expect(normalizeWebUrl(' https://Example.com/article#fragment ')).toBe('https://example.com/article');
    for (const url of ['file:///etc/passwd','javascript:alert(1)','ftp://example.com','https://user:secret@example.com','http://localhost','http://localhost.','http://127.1','http://2130706433','http://0x7f000001','http://169.254.169.254/latest','http://192.168.1.1','http://10.0.0.1','http://[::1]','http://[::ffff:127.0.0.1]','http://[fc00::1]','http://example.com:8080','http://host.local']) expect(() => normalizeWebUrl(url), url).toThrow();
    for (const ip of ['0.0.0.0','100.64.0.1','172.31.1.1','192.0.0.1','224.0.0.1','::','fe80::1','2001:db8::1','::ffff:10.0.0.1']) expect(isPublicAddress(ip), ip).toBe(false);
    expect(isPublicAddress('93.184.216.34')).toBe(true); expect(isPublicAddress('2606:4700:4700::1111')).toBe(true);
  });
  it('rejects private DNS and mixed answers before opening a socket', async () => {
    vi.mocked(lookup).mockResolvedValueOnce([{ address: '127.0.0.1', family: 4 }] as never);
    await expect(fetchPublicUrl('https://public-name.test', { maxBytes: 1024 })).rejects.toThrow('blocked_url');
    vi.mocked(lookup).mockResolvedValueOnce([{ address: '93.184.216.34', family: 4 }, { address: '10.0.0.1', family: 4 }] as never);
    await expect(fetchPublicUrl('https://public-name.test', { maxBytes: 1024 })).rejects.toThrow('blocked_url');
  });
  it('bounds even a stalled DNS lookup with the request deadline', async () => {
    vi.mocked(lookup).mockImplementationOnce(() => new Promise(() => {}) as never);
    await expect(fetchPublicUrl('https://slow-dns.test', { maxBytes: 1024, timeoutMs: 5 })).rejects.toThrow('fetch_timeout');
  });
});
describe('web article normalization', () => {
  it('extracts readable text, headings, tables and lazy images without HTML or tracking URLs in renderable output', () => {
    const { content, images } = extractWebArticle(readingWebHtml(), 'https://articles.test/folder/story');
    expect(content.title).toContain('Article version 1');
    const text = content.blocks.map(block => block.text).join('\n');
    expect(text).toContain('主动阅读'); expect(text).not.toMatch(/Navigation links|Advertisement should|Footer links|__webInjected|login form/);
    expect(content.blocks.some(block => block.kind === 'heading')).toBe(true);
    const rows = content.blocks.filter(block => block.table);
    expect(rows[0].table!.cells[0]).toMatchObject({ header: true, colSpan: 2 });
    expect(images).toHaveLength(1); expect(images[0].url).toBe('https://articles.test/diagram.png');
    expect(content.blocks.find(block => block.image)?.image?.src).toMatch(/^reading-asset:[0-9a-f]{64}$/);
    expect(extractWebArticle(readingWebHtml(), 'https://articles.test/folder/story').content).toEqual(content);
    expect(content.blocks.filter(block => block.paragraph).map(block => block.id)).toEqual(content.blocks.filter(block => block.paragraph).map((_, i) => `p-${i + 1}`));
  });
  it('resolves base/srcset images, blocks unsafe images, and reports non-articles clearly', () => {
    const html = readingWebHtml().replace('<meta charset="UTF-8"/>','<meta charset="UTF-8"/><base href="https://cdn.test/images/"/>').replace('data-src="/diagram.png"','srcset="first.png 1x, second.png 2x"');
    expect(extractWebArticle(html, 'https://articles.test/story').images[0].url).toBe('https://cdn.test/images/first.png');
    expect(extractWebArticle(html.replace('srcset=', 'src="/missing-placeholder.gif" srcset='), 'https://articles.test/story').images[0].url).toBe('https://cdn.test/images/first.png');
    expect(extractWebArticle(readingWebHtml(1,'http://127.0.0.1/private.png'), 'https://articles.test/story').images).toEqual([]);
    expect(() => extractWebArticle('<html><body><nav>Home</nav><div>Loading...</div></body></html>', 'https://articles.test')).toThrow('no_article');
  });
});

describe('web math preservation', () => {
  it('keeps GitHub, KaTeX, MathML and MathJax TeX while discarding executable markup', () => {
    const formulas = '<p>Inline <math-renderer data-inline="true" data-math="E=mc^2"><svg>duplicate</svg></math-renderer> formula.</p><p><span class="katex"><math><semantics><mi>x</mi><annotation encoding="application/x-tex">x^2+1</annotation></semantics></math><span>duplicate</span></span></p><p><script type="math/tex; mode=display">\\sum_{i=1}^n i</script></p>';
    const { content } = extractWebArticle(readingWebHtml().replace('<h2>', `${formulas}<h2>`), 'https://articles.test/story');
    const text = content.blocks.map(block => block.text).join('\n');
    expect(text).toContain('$E=mc^2$'); expect(text).toContain('$x^2+1$'); expect(text).toContain('$$\\sum_{i=1}^n i$$');
    expect(text).not.toContain('duplicate'); expect(text).not.toContain('__webInjected');
  });
});

it('retains all eighteen chapter illustrations and normalizes GitHub math delimiters', () => {
  const illustrations = Array.from({ length: 18 }, (_, i) => `<img src="/chapter-${i}.png"/>`).join('');
  const html = readingWebHtml().replace('<h2>', () => `<p><math-renderer>\\(x_1\\)</math-renderer><math-renderer>$$\\sum_i x_i$$</math-renderer></p>${illustrations}<h2>`);
  const article = extractWebArticle(html, 'https://articles.test/story');
  expect(article.images).toHaveLength(19);
  const text = article.content.blocks.map(block => block.text).join('\n');
  expect(text).toContain('$x_1$'); expect(text).toContain('$$\\sum_i x_i$$'); expect(text).not.toContain('$\\(');
});

it('extracts bounded embedded images without routing data URLs through the network', () => {
  const url = 'data:image/png;base64,iVBORw0KGgo=';
  const { images } = extractWebArticle(readingWebHtml(1, url), 'https://articles.test/story');
  expect(images).toHaveLength(1); expect(images[0].inline?.contentType).toBe('image/png');
  expect(Buffer.from(images[0].inline!.bytes).toString('base64')).toBe('iVBORw0KGgo=');
  expect(extractWebArticle(readingWebHtml(1, 'data:text/html;base64,PHNjcmlwdD4='), 'https://articles.test/story').images).toHaveLength(0);
});
