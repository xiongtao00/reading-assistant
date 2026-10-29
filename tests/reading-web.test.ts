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

it('preserves all GitHub Markdown heading wrappers, short passages and code without site chrome', () => {
  const headings = Array.from({ length: 33 }, (_, i) => `<div class="markdown-heading"><h${i ? 2 : 1}>${i ? `11.${i} Section` : 'Chapter eleven'}</h${i ? 2 : 1}><a class="anchor"><svg>link icon</svg></a></div>`).join('');
  const html = `<html><head><title>Repository view</title></head><body><nav>Repository navigation</nav><article class="markdown-body">${headings}<p>A short passage.</p><pre><code>const evidence = true;\nconst recall = true;</code></pre>${readingWebHtml().match(/<article>([\s\S]*)<\/article>/)![1]}</article><p>Repository footer chrome</p></body></html>`;
  const article = extractWebArticle(html, 'https://github.com/example/book/blob/main/chapter.md');
  expect(article.content.blocks.filter(block => block.kind === 'heading').slice(0,33).map(block => block.text)).toEqual(Array.from({ length: 33 }, (_, i) => i ? `11.${i} Section` : 'Chapter eleven'));
  expect(article.content.title).toBe('Chapter eleven');
  expect(article.content.blocks.some(block => block.text === 'A short passage.')).toBe(true);
  expect(article.content.blocks.some(block => block.kind === 'code' && block.text === 'const evidence = true;\nconst recall = true;')).toBe(true);
  expect(article.content.blocks.map(block => block.text).join('\n')).not.toMatch(/Repository navigation|Repository footer chrome|link icon|__webInjected/);
  expect(article.images).toHaveLength(1);
});

it('restores original GitHub math with escaped underscores, stars, entities and less-than signs', () => {
  const raw = ['# Math chapter', '', '$\\text{tool\\_name}$', '', '$$', 'r(a,a^*) = \\begin{cases}1 & a=a^* \\\\ 0 & \\text{otherwise}\\end{cases}', '$$', '', '$$a_{<t}$$', '', '<img src="images/figure.png" onerror="bad()"/>'];
  const payload = { payload: { 'codeViewBlobLayoutRoute.StyledBlob': { rawLines: raw }, codeViewBlobLayoutRoute: { blob: { rawBlobUrl: 'https://raw.githubusercontent.com/org/book/main/chapter.md' } } } };
  const html = `<html><body><article class="markdown-body"><math-renderer>$$a^_$$</math-renderer></article><script type="application/json">${JSON.stringify(payload).replace(/</g, '\\u003c')}</script></body></html>`;
  const { content, images } = extractWebArticle(html, 'https://github.com/org/book/blob/main/chapter.md');
  const text = content.blocks.map(block => block.text).join('\n');
  expect(text).toContain('a^*'); expect(text).toContain('\\text{tool\\_name}'); expect(text).toContain('1 & a=a^*'); expect(text).toContain('a_{<t}'); expect(text).not.toContain('a^_');
  expect(content.blocks.filter(block => block.kind === 'heading')).toHaveLength(1);
  expect(images[0].url).toBe('https://raw.githubusercontent.com/org/book/main/images/figure.png');
});

it('extracts Sina topic data as sections and linked stories without executing scripts', () => {
  const data = { data: { apiRes: { data: { meta: { title: 'A news topic' }, components: [{ type: 'wap_zt_std_theme_feed', meta: { title: 'Latest updates' }, data: [{ title: 'A clear headline with evidence', url: 'https://news.sina.cn/story', media: 'A newsroom', summary: 'A detailed summary of the story to read and question.', pics: ['https://images.test/a.png'] }, { title: 'Unsafe item', url: 'http://127.0.0.1/private' }] }] } } } };
  const html = `<html><body><script>window.SM = ${JSON.stringify(data)}; window.__injected=true;</script></body></html>`;
  const article = extractWebArticle(html, 'https://news.sina.cn/zt_d/topic');
  expect(article.content.title).toBe('A news topic');
  expect(article.content.blocks.some(block => block.link === 'https://news.sina.cn/story')).toBe(true);
  expect(article.content.blocks.map(block => block.text).join(' ')).toContain('A detailed summary');
  expect(article.content.blocks.map(block => block.text).join(' ')).not.toMatch(/__injected|Unsafe item/);
  expect(article.images).toHaveLength(1);
  expect(() => extractWebArticle(html, 'https://other.test/topic')).toThrow('no_article');
});

it('preserves safe paragraph link ranges without changing text or paragraph boundaries', () => {
  const html = `<html><body><article class="markdown-body"><h1>Links chapter</h1><p>Read   <a href="../next?a=1&amp;b=2">the <strong>next</strong> article</a> then <a href="javascript:alert(1)">unsafe text</a> and <a href="https://example.com/end">the end</a>.</p><ul><li>Choose <a href="https://example.com/list">this item</a> for further details.</li></ul></article></body></html>`;
  const { content } = extractWebArticle(html, 'https://github.com/example/book/blob/main/chapter.md');
  const paragraph = content.blocks.find(block => block.text.startsWith('Read'))!;
  expect(paragraph.text).toBe('Read the next article then unsafe text and the end.');
  expect(paragraph.links?.map(link => ({ text: paragraph.text.slice(link.start, link.end), url: link.url }))).toEqual([{ text: 'the next article', url: 'https://github.com/example/book/blob/next?a=1&b=2' }, { text: 'the end', url: 'https://example.com/end' }]);
  const list = content.blocks.find(block => block.text.startsWith('• Choose'))!;
  expect(list.links?.map(link => list.text.slice(link.start, link.end))).toEqual(['this item']);
});

it('ignores comments when walking an ordinary article', () => {
  const paragraph = 'An ordinary news paragraph has enough text to be extracted reliably and retain the complete story.';
  const html = `<html><head><title>News article</title></head><body><article><h1>News article</h1><!-- news tracking placeholder --><div><!-- wrapper comment --><p>${paragraph}</p><p>${paragraph}</p></div></article></body></html>`;
  const { content } = extractWebArticle(html, 'https://news.sina.cn/2026-10-29/detail-example.d.html');
  expect(content.blocks.filter(block => block.text === paragraph)).toHaveLength(2);
  expect(content.blocks.some(block => block.text.includes('comment') || block.text.includes('tracking'))).toBe(false);
});
it('extracts WeChat article hidden until scripts run, including lazy images and title', () => {
  const html = `<html><body><h1 id="activity-name">微信公众号正文标题</h1><div id="js_content" style="visibility:hidden;opacity:0" aria-hidden="true"><!-- tracking --><p>这里是完整的微信公众号正文，原站在脚本运行前隐藏正文，但静态 HTML 中已经包含可阅读的文章内容。</p><img data-src="https://mmbiz.qpic.cn/article.png"><script>window.injected=true</script></div><p>不应混入的推荐广告</p></body></html>`;
  const { content, images } = extractWebArticle(html, 'https://mp.weixin.qq.com/s/example');
  expect(content.title).toBe('微信公众号正文标题'); expect(content.blocks[0].text).toBe(content.title);
  expect(content.blocks.some(block => block.text.includes('完整的微信公众号正文'))).toBe(true);
  expect(content.blocks.some(block => /推荐广告|injected|tracking/.test(block.text))).toBe(false);
  expect(images.map(image => image.url)).toEqual(['https://mmbiz.qpic.cn/article.png']);
});
it('rejects verification pages rather than saving a challenge as an article', () => {
  for (const url of ['https://mp.weixin.qq.com/mp/wappoc_appmsgcaptcha?token=example','https://mp.weixin.qq.com/s/example']) {
    expect(() => extractWebArticle('<html><body><h1>环境异常</h1><p>当前环境异常，完成验证后即可继续访问。</p></body></html>', url)).toThrow('access_restricted');
  }
});

it('preserves WeChat video placeholders and table-cell videos without arbitrary iframes', () => {
  const html = `<html><body><h1 id="activity-name">Video article</h1><div id="js_content"><p>Enough article text to preserve a complete and readable explanation of this embedded video example.</p><iframe class="video_iframe" data-mpvid="wxv_example1" data-ratio="0.5625" data-cover="https%3A%2F%2Fexample.com%2Fcover.png"></iframe><iframe src="https://evil.example/"></iframe><table><tr><td>Video comparison<iframe class="video_iframe" data-mpvid="wxv_example2"></iframe></td></tr></table></div></body></html>`;
  const { content, images } = extractWebArticle(html, 'https://mp.weixin.qq.com/s/example');
  expect(content.blocks.find(block => block.video)?.video).toMatchObject({ id: 'wxv_example1', aspectRatio: 16 / 9 });
  expect(content.blocks.find(block => block.table)?.table?.cells[0].videos?.[0].id).toBe('wxv_example2');
  expect(images.map(image => image.url)).toContain('https://example.com/cover.png');
  expect(JSON.stringify(content)).not.toContain('evil.example');
});
