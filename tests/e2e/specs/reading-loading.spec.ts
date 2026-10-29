import { test, expect, type Page } from '@playwright/test';
import { readingTxt } from '../fixtures/reading-text';
import { extractWebArticle } from '../../../libs/reading/web-parser.server';
import { emptyReadingState } from '../../../libs/reading/session';
const fixture = 'http://localhost:7004';
async function startWeb(page: Page, url: string) {
  await page.getByRole('button', { name: '打开网页', exact: true }).click();
  await page.getByTestId('reading-url').fill(url); await page.getByTestId('reading-url').press('Enter');
}
for (const kind of ['web', 'file'] as const) {
  test(`${kind}: immediate loading tab, stop, isolated failure and retry`, async ({ page }) => {
    await page.goto('/zh-CN'); await expect(page.getByTestId('reading-file').first()).toBeEnabled();
    await page.getByTestId('reading-file').first().setInputFiles({ name: 'original.txt', mimeType: 'text/plain', buffer: readingTxt(`Original ${Date.now()}`) });
    await expect(page.locator('.text-reader-scroll')).toBeVisible(); await expect(page.getByTestId('reading-file').first()).toBeEnabled();
    let release!: () => void, arrived!: () => void, count = 0;
    const hold = new Promise<void>(resolve => { release = resolve; }), requested = new Promise<void>(resolve => { arrived = resolve; });
    const pattern = kind === 'web' ? '**/api/reading/web' : '**/api/reading/parse';
    await page.route(pattern, async route => {
      count++;
      if (count === 1) { arrived(); await hold; await route.fulfill({ status: 422, json: { code: kind === 'web' ? 'no_article' : 'invalid_file' } }).catch(() => {}); }
      else if (count === 2) await route.fulfill({ status: 422, json: { code: kind === 'web' ? 'no_article' : 'invalid_file' } });
      else await route.continue();
    });
    if (kind === 'web') await startWeb(page, `https://article.reading.test/article?case=loading-${Date.now()}`);
    else await page.getByTestId('reading-file').first().setInputFiles({ name: 'new.txt', mimeType: 'text/plain', buffer: readingTxt(`New ${Date.now()}`) });
    await requested;
    const panel = page.getByTestId('reading-load-panel'), selected = page.getByRole('tab', { selected: true });
    await expect(page.getByRole('tab')).toHaveCount(2); await expect(panel).toHaveAttribute('data-state', 'loading');
    const id = await selected.getAttribute('id');
    await expect(page.locator('.qa-pane')).not.toContainText('正在'); await expect(page.locator('.qa-pane').getByRole('alert')).toHaveCount(0);
    await page.getByRole('tab', { name: 'original.txt', exact: true }).click(); await expect(page.locator('.text-reader-document')).toContainText('Original');
    await page.locator(`[id="${id}"]`).click();
    await panel.getByRole('button', { name: '停止加载', exact: true }).click(); release();
    await expect(panel).toHaveAttribute('data-state', 'cancelled'); await expect(page.getByTestId('reading-file').first()).toBeEnabled();
    await panel.getByRole('button', { name: '重新加载', exact: true }).click();
    await expect(panel).toHaveAttribute('data-state', 'error'); await expect(selected).toHaveAttribute('id', id!);
    await expect(panel.getByRole('alert')).toBeVisible(); await expect(page.locator('.qa-pane').getByRole('alert')).toHaveCount(0);
    await panel.getByRole('button', { name: '重新加载', exact: true }).click();
    await expect(panel).toHaveCount(0); await expect(page.locator('.text-reader-scroll')).toBeVisible(); await expect(page.getByRole('tab')).toHaveCount(2);
    await page.getByRole('tab', { name: 'original.txt', exact: true }).click(); await expect(page.locator('.text-reader-document')).toContainText('Original');
  });
}

test('stop refresh aborts the server fetch, keeps the old snapshot, and permits another refresh', async ({ page }) => {
  const key = `abort-${Date.now()}`, url = `https://article.reading.test/article?case=${key}`;
  await page.goto('/zh-CN'); await startWeb(page, url);
  const status = page.getByTestId('reading-save-state'); await expect(status).toHaveAttribute('data-status', 'saved');
  const firstId = await status.getAttribute('data-document-id'); await expect(page.getByRole('button', { name: '打开网页', exact: true })).toBeEnabled();
  await page.request.post(`${fixture}/state`, { data: { key, hold: true } });
  const refresh = page.getByTestId('reading-tab-refresh'); await refresh.click();
  await expect.poll(async () => (await (await page.request.get(`${fixture}/stats?case=${key}`)).json()).started).toBe(1);
  await expect(refresh).toHaveAttribute('aria-label', '停止加载'); await refresh.click();
  await expect(refresh).toHaveAttribute('aria-label', /刷新/);
  await expect.poll(async () => (await (await page.request.get(`${fixture}/stats?case=${key}`)).json()).aborted).toBe(1);
  await expect(status).toHaveAttribute('data-document-id', firstId!); await expect(page.getByRole('tab')).toHaveCount(1);
  await expect(page.locator('.pdf-pane').getByRole('alert')).toHaveCount(0);
  await page.request.post(`${fixture}/state`, { data: { key, hold: false, version: 2 } });
  await refresh.click(); await expect(page.getByRole('tab', { name: 'Article version 2', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab')).toHaveCount(2);
});

function snapshotResponse(html: string, url: string) {
  const { content } = extractWebArticle(html, url);
  const id = 'a'.repeat(64), snapshotId = 'b'.repeat(64), parser = { id: 'reading-web', version: '1' };
  return { document: { id, title: content.title, fingerprint: id, format: 'web', revision: 0, state: emptyReadingState(), import: { snapshotId, modelVersion: 1, parser } }, snapshot: { documentId: id, snapshotId, modelVersion: 1, parser, createdAt: new Date().toISOString(), source: { kind: 'web', url, finalUrl: url, fetchedAt: new Date().toISOString(), fingerprint: id }, content, resources: [] }, scope: 'guest', versions: [] };
}
test('GitHub original formula characters render with no KaTeX errors', async ({ page }) => {
  const raw = ['# Formula chapter', '', '$\\text{tool\\_name}$', '', '$$', 'r(a,a^*)=\\begin{cases}1 & a=a^* \\\\ 0 & \\text{otherwise}\\end{cases}', '$$', '', '$$a_{<t}$$'];
  const data = { payload: { 'codeViewBlobLayoutRoute.StyledBlob': { rawLines: raw } } };
  const html = `<html><body><article class="markdown-body"><p>Broken display</p></article><script type="application/json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script></body></html>`;
  const url = 'https://github.com/example/book/blob/main/chapter.md';
  await page.route('**/api/reading/web', route => route.fulfill({ json: snapshotResponse(html, url) }));
  await page.goto('/zh-CN'); await startWeb(page, url);
  await expect(page.locator('.text-reader-document .katex')).toHaveCount(3); await expect(page.locator('.katex-error')).toHaveCount(0);
  await expect(page.locator('.text-reader-document')).toContainText('tool_name');
});

test('Sina topic embedded JSON renders headings, summaries and safe story links', async ({ page }) => {
  const data = { data: { apiRes: { data: { meta: { title: '新闻专题' }, components: [{ type: 'wap_zt_std_theme_feed', meta: { title: '最新报道' }, data: [{ title: '一则有依据的新闻标题', url: 'https://news.sina.cn/example', summary: '这里是新闻摘要，保留网站提供的内容，不伪造未加载的新闻全文。' }] }] } } } };
  const html = `<html><body><script>window.SM = ${JSON.stringify(data)}; window.__topicInjected=true;</script></body></html>`, url = 'https://news.sina.cn/zt_d/example';
  await page.route('**/api/reading/web', route => route.fulfill({ json: snapshotResponse(html, url) }));
  await page.goto('/zh-CN'); await startWeb(page, url);
  await expect(page.locator('.text-reader-document h1')).toHaveText('新闻专题');
  await expect(page.locator('.text-reader-document a')).toHaveAttribute('href', 'https://news.sina.cn/example');
  await expect(page.locator('.text-reader-document')).toContainText('这里是新闻摘要');
  expect(await page.evaluate(() => (window as unknown as { __topicInjected?: boolean }).__topicInjected)).toBeUndefined();
});

test('web body links open internal tabs with keyboard support, reuse and isolated failure', async ({ page }) => {
  const source = 'https://github.com/example/book/blob/main/source.md', next = 'https://example.com/next', broken = 'https://example.com/broken';
  const responses = [snapshotResponse(`<html><body><article class="markdown-body"><h1>Source article</h1><p>Read <a href="${next}">the next article</a> or <a href="${broken}">broken article</a>.</p></article></body></html>`, source), snapshotResponse(`<html><body><article class="markdown-body"><h1>Next article</h1><p>Continue reading this second article, or go back to <a href="${source}">source article</a>.</p></article></body></html>`, source)];
  responses[1].document.id = 'c'.repeat(64); responses[1].snapshot.documentId = responses[1].document.id;
  responses[1].snapshot.source.url = next; responses[1].snapshot.source.finalUrl = next;
  const requests: string[] = [];
  await page.route('**/api/reading/web', route => {
    const url = route.request().postDataJSON().url; requests.push(url);
    return url === broken ? route.fulfill({ status: 422, json: { code: 'no_article' } }) : route.fulfill({ json: responses[url === next ? 1 : 0] });
  });
  await page.goto('/zh-CN'); await startWeb(page, source);
  const link = page.locator('.text-reader-document').getByRole('link', { name: 'the next article' });
  await expect(link).toHaveAttribute('href', next);
  const originalId = await page.getByRole('tab', { selected: true }).getAttribute('id');
  await link.focus(); await link.press('Enter');
  await expect(page.getByRole('tab', { name: 'Next article', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab')).toHaveCount(2); expect(page.context().pages()).toHaveLength(1);
  await page.locator('.text-reader-document').getByRole('link', { name: 'source article' }).click();
  await expect(page.locator(`[id="${originalId}"]`)).toHaveAttribute('aria-selected', 'true');
  expect(requests).toEqual([source, next]); await expect(page.getByRole('tab')).toHaveCount(2);
  await page.locator('.text-reader-document').getByRole('link', { name: 'broken article' }).click();
  await expect(page.getByTestId('reading-load-panel').getByRole('alert')).toBeVisible();
  await expect(page.getByRole('tab')).toHaveCount(3); await expect(page.locator('.qa-pane').getByRole('alert')).toHaveCount(0);
  expect(page.context().pages()).toHaveLength(1);
});

test('WeChat hidden article renders safely and restricted sources fail inside their tab', async ({ page }) => {
  const url = 'https://mp.weixin.qq.com/s/article', html = '<html><body><h1 id="activity-name">微信文章</h1><div id="js_content" style="visibility:hidden;opacity:0"><!-- comment --><p>这里是微信文章正文，静态页面中已经包含这些可阅读文字，不需要执行网站脚本才能提取和阅读。</p><script>window.__wechatInjected=true</script></div></body></html>';
  await page.route('**/api/reading/web', route => route.request().postDataJSON().url === url ? route.fulfill({ json: snapshotResponse(html, url) }) : route.fulfill({ status: 422, json: { code: 'access_restricted' } }));
  await page.goto('/zh-CN'); await startWeb(page, url);
  await expect(page.locator('.text-reader-document h1')).toHaveText('微信文章');
  await expect(page.locator('.text-reader-document')).toContainText('这里是微信文章正文');
  expect(await page.evaluate(() => (window as unknown as { __wechatInjected?: boolean }).__wechatInjected)).toBeUndefined();
  await expect(page.getByRole('button', { name: '打开网页', exact: true })).toBeEnabled();
  await startWeb(page, 'https://zhuanlan.zhihu.com/p/example');
  await expect(page.getByTestId('reading-load-panel').getByRole('alert')).toContainText('网站限制了访问');
  await expect(page.getByRole('tab')).toHaveCount(2); await expect(page.locator('.qa-pane').getByRole('alert')).toHaveCount(0);
  await page.getByRole('tab', { name: '微信文章', exact: true }).click();
  await expect(page.locator('.text-reader-document')).toContainText('这里是微信文章正文');
});

import { readingAnimatedGif } from '../fixtures/reading-animated';
import { createHash } from 'node:crypto';
test('large GIF image stays animated in the reader', async ({ page }) => {
  const gif = readingAnimatedGif(), url = 'https://mp.weixin.qq.com/s/animated';
  const data = snapshotResponse('<html><body><h1 id="activity-name">动图阅读</h1><div id="js_content"><p>网页动图应保留原始动画帧并在阅读区播放，正文和图片都能正常保存与读取，不转换为静态缩略图。</p><img data-src="https://example.com/animation.gif" alt="Animated example"></div></body></html>', url);
  const path = data.snapshot.content.blocks.find(block => block.image)!.image!.src.slice('reading-asset:'.length);
  const response = { ...data, snapshot: { ...data.snapshot, resources: [{ path, mediaType: 'image/gif', byteLength: gif.length, fingerprint: createHash('sha256').update(gif).digest('hex') }] } };
  await page.route('**/api/reading/web', route => route.fulfill({ json: response }));
  await page.route('**/api/reading/documents/*/images/*', route => route.fulfill({ contentType: 'image/gif', body: gif }));
  await page.goto('/zh-CN'); await startWeb(page, url);
  const img = page.locator('.text-reader-document img');
  await expect.poll(() => img.evaluate(node => (node as HTMLImageElement).naturalWidth)).toBe(2);
  const frames = await img.evaluate(async node => {
    const bytes = await (await fetch((node as HTMLImageElement).src)).arrayBuffer();
    const Decoder = (window as unknown as { ImageDecoder: new (input: { data: ArrayBuffer; type: string }) => any }).ImageDecoder;
    const decoder = new Decoder({ data: bytes, type: 'image/gif' }); await decoder.tracks.ready;
    const colors = [];
    for (let index = 0; index < 2; index++) {
      const frame = await decoder.decode({ frameIndex: index });
      const canvas = document.createElement('canvas'); canvas.width = 2; canvas.height = 2;
      const context = canvas.getContext('2d')!; context.drawImage(frame.image, 0, 0); colors.push([...context.getImageData(0, 0, 1, 1).data]); frame.image.close();
    }
    const result = { count: decoder.tracks.selectedTrack.frameCount, colors }; decoder.close(); return result;
  });
  expect(frames.count).toBe(2); expect(frames.colors[0]).not.toEqual(frames.colors[1]);
});

for (const submit of ['Enter', 'confirm'] as const) test(`address without protocol defaults to HTTPS via ${submit}`, async ({ page }) => {
  const url = 'https://example.com/path?query=1';
  let requested = '';
  await page.route('**/api/reading/web', route => {
    requested = route.request().postDataJSON().url;
    const data = snapshotResponse('<html><body><article class="markdown-body"><h1>Completed address</h1><p>A complete readable article with enough content to exercise the normal import flow and display its title.</p></article></body></html>', 'https://github.com/example/book/blob/main/page.md');
    data.snapshot.source.url = url; data.snapshot.source.finalUrl = url;
    return route.fulfill({ json: data });
  });
  await page.goto('/zh-CN'); await page.getByRole('button', { name: '打开网页', exact: true }).click();
  const input = page.getByTestId('reading-url');
  await input.fill('not a URL'); await input.press('Enter'); await expect(input).toBeVisible(); expect(requested).toBe('');
  await input.fill('  example.com/path?query=1  ');
  if (submit === 'Enter') await input.press('Enter'); else await page.locator('.reading-web-dialog').getByRole('button', { name: '确认', exact: true }).click();
  await expect(page.locator('.text-reader-document h1')).toHaveText('Completed address'); expect(requested).toBe(url);
});

import { readFileSync } from 'node:fs';
test('WeChat videos survive extraction, play inside the reader and retry failures', async ({ page }) => {
  const url = 'https://mp.weixin.qq.com/s/video', clip = readFileSync('tests/e2e/fixtures/reading-video.mp4');
  const html = '<html><body><h1 id="activity-name">视频文章</h1><div id="js_content"><p>文章包含可播放视频和表格内视频，正文仍可正常阅读和提问，原网页脚本不得进入阅读器执行。</p><iframe class="video_iframe" data-mpvid="wxv_test"></iframe><table><tr><td>对比视频<iframe class="video_iframe" data-mpvid="wxv_table"></iframe></td></tr></table><script>window.__videoInjected=true</script></div></body></html>';
  await page.route('**/api/reading/web', route => route.fulfill({ json: snapshotResponse(html, url) }));
  let mediaRequests = 0;
  await page.route('**/api/reading/documents/*/videos/*', route => {
    mediaRequests++;
    return mediaRequests === 1 ? route.fulfill({ status: 422, json: { code: 'fetch_failed' } }) : route.fulfill({ status: 206, headers: { 'content-type': 'video/mp4', 'accept-ranges': 'bytes', 'content-range': `bytes 0-${clip.length - 1}/${clip.length}` }, body: clip });
  });
  await page.goto('/zh-CN'); await startWeb(page, url);
  await expect(page.getByTestId('reading-video')).toHaveCount(2);
  await expect(page.locator('.text-reader-document iframe')).toHaveCount(0);
  expect(mediaRequests).toBe(0);
  await page.getByRole('button', { name: '播放视频', exact: true }).first().click();
  await expect(page.getByRole('button', { name: '重试播放', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '重试播放', exact: true }).click();
  const video = page.locator('video'); await expect.poll(() => video.evaluate(video => video.readyState)).toBeGreaterThanOrEqual(2);
  await video.evaluate(video => video.play()); await expect.poll(() => video.evaluate(video => video.currentTime)).toBeGreaterThan(.1);
  await video.evaluate(video => { video.currentTime = 1; }); await expect.poll(() => video.evaluate(video => video.currentTime)).toBeGreaterThanOrEqual(1);
  expect(await page.evaluate(() => (window as unknown as { __videoInjected?: boolean }).__videoInjected)).toBeUndefined();
  await page.getByRole('tab', { selected: true }).locator('..').locator('.reading-tab-close').click();
  await expect(page.locator('video')).toHaveCount(0);
});
