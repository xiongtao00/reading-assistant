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
