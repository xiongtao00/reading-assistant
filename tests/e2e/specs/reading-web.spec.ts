import { test, expect, type Page, type APIRequestContext } from '@playwright/test';
import { readingTxt } from '../fixtures/reading-text';
const status = (page: Page) => page.getByTestId('reading-save-state');
const fixture = 'http://localhost:7004';
const key = () => `web-${Date.now()}-${Math.random().toString(36).slice(2)}`;
async function sourceState(request: APIRequestContext, value: Record<string, unknown>) { expect((await request.post(`${fixture}/state`, { data: value })).ok()).toBeTruthy(); }
async function stats(request: APIRequestContext, key: string) { return (await request.get(`${fixture}/stats?case=${key}`)).json(); }
async function open(page: Page, url: string) {
  await expect(page.getByRole('button', { name: '打开网页', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: '打开网页', exact: true }).click();
  await expect(page.getByTestId('reading-url')).toBeFocused();
  await page.getByTestId('reading-url').fill(url);
  const opened = page.waitForResponse(response => response.url().endsWith('/api/reading/web'));
  await page.getByRole('button', { name: '确认', exact: true }).click();
  const response = await opened; expect(response.ok()).toBeTruthy(); const data = await response.json();
  await expect(status(page)).toHaveAttribute('data-document-id', data.document.id);
  await expect(page.getByRole('button', { name: '打开网页', exact: true })).toBeEnabled(); return data;
}
async function webMenu(page: Page) {
  const menu = page.getByRole('dialog', { name: '网页选项', exact: true });
  if (!await menu.isVisible()) await page.getByRole('tab', { selected: true }).click({ button: 'right' });
  await expect(menu).toBeVisible();
}
async function selectVersion(page: Page, id: string) {
  await webMenu(page); await page.getByTestId('reading-web-versions').selectOption(id);
}
async function refetch(page: Page) {
  const response = page.waitForResponse(response => response.url().endsWith('/api/reading/web'));
  await page.getByRole('tab', { selected: true }).locator('..').getByTestId('reading-tab-refresh').click();
  const result = await response; expect(result.ok()).toBeTruthy(); const data = await result.json();
  await expect(status(page)).toHaveAttribute('data-document-id', data.document.id);
  await expect(page.getByRole('button', { name: '打开网页', exact: true })).toBeEnabled(); return data;
}
for (const selection of ['body', 'table']) {
  test(`web ${selection}: questions, immutable versions, saved images, source navigation and refetch`, async ({ page }) => {
    const articleKey = key(), url = `https://article.reading.test/article?case=${articleKey}`;
    const directRequests: string[] = []; page.on('request', request => { if (request.url().includes('.reading.test')) directRequests.push(request.url()); });
    await page.route('**/api/reading/questions', route => route.fulfill({ json: { questions: [{ question: '这段证据如何支持论点？', referenceAnswer: route.request().postDataJSON().text }] } }));
    await page.goto('/zh-CN'); const first = await open(page, url);
    expect(first.snapshot.source).toMatchObject({ kind: 'web', url, finalUrl: url });
    expect(first.snapshot.resources).toHaveLength(1);
    await webMenu(page);
    await expect(page.getByTestId('reading-web-source')).toContainText(articleKey);
    await page.keyboard.press('Escape');
    await expect(page.locator('.text-reader-document')).not.toContainText('Navigation links should disappear');
    const image = page.locator('.text-reader-document img');
    await image.scrollIntoViewIfNeeded(); await expect.poll(() => image.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    await expect(image).toHaveAttribute('src', /^blob:/);
    const target = selection === 'body' ? page.locator('[data-paragraph="1"]') : page.locator('table tr').nth(1);
    const paragraph = Number(await target.getAttribute('data-paragraph'));
    await target.scrollIntoViewIfNeeded();
    await page.waitForTimeout(150); // Settle the scroll before dispatching a synthetic selection.
    await target.evaluate(element => {
      const range = document.createRange(); range.selectNodeContents(element.querySelector('td:last-child') || element.querySelector('p') || element);
      const selected = window.getSelection()!; selected.removeAllRanges(); selected.addRange(range);
      element.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
    await page.getByRole('menuitem', { name: '被提问' }).click();
    const card = page.getByTestId('reading-card'); await expect(card).toHaveCount(1);
    await card.locator('textarea').fill('旧版本的回答必须保留');
    await card.getByRole('button', { name: '提交答案', exact: true }).click();
    await card.getByRole('button', { name: '查看答案', exact: true }).click();
    await card.getByRole('button', { name: `原文第 ${paragraph} 段`, exact: true }).click();
    await expect(page.locator('.text-reader-scroll')).toHaveAttribute('data-focus-highlights', '1');
    const boxes = await page.locator('.simple-header,.qa-pane').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().width));
    const reader = page.locator('.text-reader-scroll'); await reader.evaluate(root => root.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, ctrlKey: true, bubbles: true, cancelable: true })));
    await expect.poll(() => page.locator('.text-reader-document').evaluate(element => parseFloat(getComputedStyle(element).fontSize) * Number(getComputedStyle(element).zoom))).toBeGreaterThan(18);
    expect(await page.locator('.simple-header,.qa-pane').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().width))).toEqual(boxes);
    expect(await page.evaluate(() => visualViewport!.scale)).toBe(1);
    await expect(status(page)).toHaveAttribute('data-status', 'saved');
    const unchanged = await refetch(page); expect(unchanged.document.id).toBe(first.document.id);
    await webMenu(page);
    await expect(page.getByTestId('reading-web-source')).toContainText('内容未变化');
    await page.keyboard.press('Escape');
    await sourceState(page.request, { key: articleKey, version: 2 });
    const second = await refetch(page); expect(second.document.id).not.toBe(first.document.id);
    await expect(page.getByRole('tab')).toHaveCount(2); await expect(card).toHaveCount(0);
    expect(second.snapshot.source.previousDocumentId).toBe(first.document.id);
    await webMenu(page);
    await expect(page.getByTestId('reading-web-versions').locator('option')).toHaveCount(2);
    await selectVersion(page, first.document.id);
    await expect(card.locator('textarea')).toHaveValue('旧版本的回答必须保留');
    await expect(card.locator('textarea')).toBeDisabled();
    // Close the old tab, then recover it from server history, without re-fetching the source.
    await page.getByRole('button', { name: '关闭 Article version 1', exact: true }).click();
    const beforeHistory = await stats(page.request, articleKey);
    await selectVersion(page, first.document.id);
    await expect(card.locator('textarea')).toHaveValue('旧版本的回答必须保留');
    expect((await stats(page.request, articleKey)).count).toBe(beforeHistory.count);
    await sourceState(page.request, { key: articleKey, offline: true });
    await page.reload(); await expect(card.locator('textarea')).toHaveValue('旧版本的回答必须保留');
    await image.scrollIntoViewIfNeeded(); await expect.poll(() => image.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    expect((await stats(page.request, articleKey)).count).toBe(beforeHistory.count);
    await page.getByRole('button', { name: '打开网页', exact: true }).click();
    await page.getByTestId('reading-url').fill(url); await page.getByTestId('reading-url').press('Enter');
    await expect(status(page)).toHaveAttribute('data-document-id', second.document.id);
    expect((await stats(page.request, articleKey)).count).toBe(beforeHistory.count);
    const failed = page.waitForResponse(response => response.url().endsWith('/api/reading/web'));
    await page.getByRole('tab', { selected: true }).locator('..').getByTestId('reading-tab-refresh').click(); expect((await failed).status()).toBe(422);
    await expect(page.locator('.pdf-pane').getByRole('alert')).toContainText('网页抓取失败');
    await expect(status(page)).toHaveAttribute('data-document-id', second.document.id);
    expect(directRequests).toEqual([]);
    const requestHeaders = await stats(page.request, articleKey);
    expect(requestHeaders.cookie).toBeUndefined(); expect(requestHeaders.authorization).toBeUndefined(); expect(requestHeaders.referer).toBeUndefined();
  });
}

test('web APIs enforce ownership, private/DNS/redirect boundaries and recoverable error states', async ({ page, browser }) => {
  await page.goto('/en'); const articleKey = key();
  await page.getByRole('button', { name: 'Open web page', exact: true }).click();
  await page.getByTestId('reading-url').fill(`https://redirect.reading.test/redirect?case=${articleKey}`);
  const ready = page.waitForResponse(response => response.url().endsWith('/api/reading/web'));
  await page.getByTestId('reading-url').press('Enter'); const first = await (await ready).json();
  await expect(status(page)).toHaveAttribute('data-document-id', first.document.id);
  expect(first.snapshot.source.finalUrl).toBe(`https://article.reading.test/article?case=${articleKey}`);
  const other = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  expect((await other.request.get(`/api/reading/documents/${first.document.id}?snapshot=1`)).status()).toBe(404);
  expect((await other.request.get(`/api/reading/documents/${first.document.id}/images/${first.snapshot.resources[0].path}`)).status()).toBe(404);
  expect((await other.request.post('/api/reading/web', { data: { documentId: first.document.id } })).status()).toBe(404); await other.close();
  expect((await page.request.post('/api/reading/web', { headers: { Origin: 'https://attacker.test' }, data: { url: 'https://article.reading.test/article' } })).status()).toBe(403);
  for (const [url, code] of [
    ['file:///etc/passwd', 'invalid_url'], ['https://user:password@article.reading.test/', 'invalid_url'],
    ['http://127.0.0.1/secret', 'blocked_url'], ['http://169.254.169.254/latest', 'blocked_url'],
    ['https://dns-private.reading.test/article', 'blocked_url'], ['https://dns-mixed.reading.test/article', 'blocked_url'],
    ['https://article.reading.test/redirect-private', 'blocked_url'], ['https://article.reading.test/loop', 'fetch_failed'],
    ['https://article.reading.test/compressed-large', 'web_too_large'], ['https://article.reading.test/pdf', 'unsupported_web'], ['https://article.reading.test/empty', 'no_article'], ['https://article.reading.test/large', 'web_too_large'],
  ]) {
    const response = await page.request.post('/api/reading/web', { data: { url: `${url}${url.includes('?') ? '&' : '?'}case=${key()}` } });
    expect(response.status(), url).toBe(422); expect((await response.json()).code, url).toBe(code);
  }
  await expect(status(page)).toHaveAttribute('data-document-id', first.document.id);
  const compressed = await page.request.post('/api/reading/web', { data: { url: `https://article.reading.test/gzip?case=${key()}` } }); expect(compressed.ok()).toBeTruthy(); expect((await compressed.json()).document.format).toBe('web');
  const resource = await page.request.get(`/api/reading/documents/${first.document.id}/images/${first.snapshot.resources[0].path}`);
  expect(resource.ok()).toBeTruthy(); expect(resource.headers()['content-type']).toBe('image/png'); expect(resource.headers()['cache-control']).toContain('private');
});

test('web snapshots restore from the server in a new browser and coexist with local files', async ({ page, browser }) => {
  const articleKey = key(), url = `https://article.reading.test/article?case=${articleKey}`;
  await page.goto('/zh-CN'); const imported = await open(page, url);
  const cookies = await page.context().cookies();
  await expect(page.getByTestId('reading-file').first()).toBeEnabled();
  await page.getByTestId('reading-file').first().setInputFiles({ name: 'local.txt', mimeType: 'text/plain', buffer: readingTxt(`Local ${Date.now()}`) });
  await expect(page.getByRole('tab')).toHaveCount(2);
  await expect(page.getByTestId('reading-file').first()).toBeEnabled();
  await expect(page.getByTestId('reading-load-panel')).toHaveCount(0);
  await page.reload(); await expect(page.getByRole('tab', { name: 'local.txt', exact: true })).toHaveAttribute('aria-selected', 'true');
  await sourceState(page.request, { key: articleKey, offline: true });
  const before = await stats(page.request, articleKey);
  const fresh = await browser.newContext({ baseURL: test.info().project.use.baseURL }); await fresh.addCookies(cookies);
  const newPage = await fresh.newPage(); await newPage.goto('/zh-CN');
  const reopened = await open(newPage, url); expect(reopened.document.id).toBe(imported.document.id);
  const image = newPage.locator('.text-reader-document img'); await image.scrollIntoViewIfNeeded();
  await expect.poll(() => image.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  expect((await stats(page.request, articleKey)).count).toBe(before.count); await fresh.close();
});

test('web dialog cancels without fetching, validates URLs, and Enter adds a tab beside a local file', async ({ page }) => {
  let fetches = 0; page.on('request', request => { if (request.url().endsWith('/api/reading/web')) fetches++; });
  await page.goto('/zh-CN');
  await expect(page.getByTestId('reading-url')).not.toBeVisible();
  await expect(page.locator('.reading-url-form')).toHaveCount(0);
  const button = page.getByRole('button', { name: '打开网页', exact: true });
  await button.click();
  const dialog = page.getByRole('dialog', { name: '打开网页' });
  await expect(dialog).toBeVisible(); await expect(page.getByTestId('reading-url')).toBeFocused();
  await page.getByTestId('reading-url').fill('https://article.reading.test/article');
  await dialog.getByRole('button', { name: '取消', exact: true }).click();
  await expect(dialog).not.toBeVisible(); await expect(button).toBeFocused();
  await button.click(); await page.keyboard.press('Escape'); await expect(dialog).not.toBeVisible();
  expect(fetches).toBe(0);
  await expect(page.getByTestId('reading-file').first()).toBeEnabled();
  await page.getByTestId('reading-file').first().setInputFiles({ name: 'local.txt', mimeType: 'text/plain', buffer: readingTxt(`Dialog ${Date.now()}`) });
  await expect(page.getByRole('tab', { name: 'local.txt', exact: true })).toBeVisible();
  const controls = page.locator('.reading-file-bar');
  await expect(controls.getByRole('button', { name: '打开网页', exact: true })).toBeVisible();
  await controls.getByRole('button', { name: '打开网页', exact: true }).click();
  await page.getByTestId('reading-url').fill('not a URL'); await page.getByTestId('reading-url').press('Enter');
  await expect(dialog).toBeVisible(); expect(fetches).toBe(0);
  await page.getByTestId('reading-url').fill(`https://article.reading.test/article?case=${key()}`);
  await page.getByTestId('reading-url').press('Enter');
  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole('tab')).toHaveCount(2);
  await expect(page.getByRole('tab', { name: 'Article version 1', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { name: 'local.txt', exact: true })).toBeVisible();
  expect(fetches).toBe(1);
});

test('web: formulas, compact tabs and pointer anchored zoom', async ({ page }) => {
  await page.goto('/zh-CN'); await open(page, `https://article.reading.test/article?case=${key()}`);
  await expect(page.locator('.text-reader-toolbar')).toHaveCount(0);
  await expect(page.getByTestId('reading-web-source')).not.toBeVisible();
  const beforeMenu = await page.locator('.text-reader-scroll').boundingBox();
  await webMenu(page);
  await expect(page.getByTestId('reading-web-source')).toBeVisible();
  expect(await page.locator('.text-reader-scroll').boundingBox()).toEqual(beforeMenu);
  await page.keyboard.press('Escape');
  await expect(page.locator('.reading-web-menu')).toHaveCount(0);
  await expect(page.getByTestId('reading-web-source')).not.toBeVisible();
  await expect(page.locator('.text-reader-document .katex')).toHaveCount(2);
  await expect(page.locator('.text-reader-document')).not.toContainText('duplicate formula');
  expect((await page.getByRole('tab', { selected: true }).locator('..').boundingBox())!.width).toBeLessThanOrEqual(130);
  await page.getByRole('button', { name: '目录', exact: true }).click();
  await page.getByRole('navigation', { name: '目录', exact: true }).getByRole('button', { name: 'Evidence and reflection', exact: true }).click();
  await page.getByRole('button', { name: '目录', exact: true }).click();
  await page.getByRole('button', { name: '放大文字', exact: true }).click();
  await expect(page.getByRole('group', { name: '缩放', exact: true }).locator('span')).toHaveText('120%');
  const deltas = await page.locator('.text-reader-scroll').evaluate(async root => {
    root.scrollTop = 700; await new Promise(requestAnimationFrame);
    const edge = root.getBoundingClientRect();
    const block = [...root.querySelectorAll<HTMLElement>('[data-paragraph]')].find(block => { const b = block.getBoundingClientRect(); return b.top > edge.top + 50 && b.bottom < edge.bottom - 30; })!;
    const before = block.getBoundingClientRect(), x = before.left + before.width * .6, y = before.top + before.height * .5;
    root.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, clientX: x, clientY: y, ctrlKey: true, bubbles: true, cancelable: true }));
    await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame);
    const after = block.getBoundingClientRect(); return [Math.abs(after.left + after.width * .6 - x), Math.abs(after.top + after.height * .5 - y)];
  });
  for (const delta of deltas) expect(delta).toBeLessThan(2);
});

test('markdown: inline and display math render without running source HTML', async ({ page }) => {
  await page.goto('/zh-CN'); await expect(page.getByTestId('reading-file').first()).toBeEnabled();
  await page.getByTestId('reading-file').first().setInputFiles({ name: 'formulas.md', mimeType: 'text/markdown', buffer: Buffer.from('# Math\n\nEnergy $E=mc^2$.\n\n$$\nx^2 + y^2 = z^2\n$$\n\n<script>window.__mathInjected=true</script>') });
  await expect(page.locator('.text-reader-document .katex')).toHaveCount(2);
  expect(await page.evaluate(() => (window as unknown as { __mathInjected?: boolean }).__mathInjected)).toBeUndefined();
});

for (const existingFile of [false, true]) {
  test(`opening web keeps the question pane quiet (${existingFile ? 'existing file' : 'empty reader'})`, async ({ page }) => {
    await page.goto('/zh-CN');
    await expect(page.getByRole('button', { name: '打开网页', exact: true })).toBeEnabled();
    if (existingFile) {
      await page.getByTestId('reading-file').first().setInputFiles({ name: 'quiet.txt', mimeType: 'text/plain', buffer: readingTxt(`Quiet ${Date.now()}`) });
      await expect(page.locator('.text-reader-scroll')).toBeVisible();
    }
    let release!: () => void, arrived!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    const requested = new Promise<void>(resolve => { arrived = resolve; });
    await page.route('**/api/reading/web', async route => { arrived(); await pending; await route.continue(); });
    await page.getByRole('button', { name: '打开网页', exact: true }).click();
    await page.getByTestId('reading-url').fill(`https://article.reading.test/article?case=${key()}`);
    const completed = page.waitForResponse(response => response.url().endsWith('/api/reading/web'));
    await page.getByTestId('reading-url').press('Enter');
    await requested;
    try {
      await expect(page.getByRole('button', { name: '打开网页', exact: true })).toBeDisabled();
      await expect(page.locator('.qa-pane .loading-line')).toHaveCount(0);
      await expect(page.locator('.qa-pane')).not.toContainText('正在');
      await expect(page.locator('.selection-empty')).toBeVisible();
      await expect(page.getByRole('tab')).toHaveCount(existingFile ? 2 : 1);
      await expect(page.getByTestId('reading-load-panel')).toHaveAttribute('data-state', 'loading');
      if (existingFile) { await page.getByRole('tab', { name: 'quiet.txt', exact: true }).click(); await expect(page.locator('.text-reader-document')).toContainText('Quiet'); }
    } finally { release(); }
    expect((await completed).ok()).toBeTruthy();
    await expect(page.getByRole('tab')).toHaveCount(existingFile ? 2 : 1);
    await expect(page.getByRole('button', { name: '打开网页', exact: true })).toBeEnabled();
    if (existingFile) await page.getByRole('tab', { name: 'Article version 1', exact: true }).click();
    await expect(page.locator('.text-reader-toolbar')).toHaveCount(0);
    await expect(page.getByTestId('reading-web-source')).not.toBeVisible();
  });
}

test('web tab refresh is on the left, works in the background, and keeps page options on the tab', async ({ page }) => {
  const articleKey = key(); await page.goto('/zh-CN');
  const first = await open(page, `https://article.reading.test/article?case=${articleKey}`);
  const tab = page.getByRole('tab', { name: 'Article version 1', exact: true });
  const refresh = tab.locator('..').getByTestId('reading-tab-refresh');
  expect((await refresh.boundingBox())!.x).toBeLessThan((await tab.boundingBox())!.x);
  await expect(page.locator('.reading-web-menu')).toHaveCount(0);
  await tab.press('Shift+F10');
  await expect(page.getByRole('dialog', { name: '网页选项', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByTestId('reading-file').first().setInputFiles({ name: 'background.txt', mimeType: 'text/plain', buffer: readingTxt(`Background ${Date.now()}`) });
  await expect(page.getByRole('tab', { name: 'background.txt', exact: true })).toHaveAttribute('aria-selected', 'true');
  await sourceState(page.request, { key: articleKey, version: 2 });
  let release!: () => void, arrived!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const requested = new Promise<void>(resolve => { arrived = resolve; });
  await page.route('**/api/reading/web', async route => { arrived(); await pending; await route.continue(); });
  const completed = page.waitForResponse(response => response.url().endsWith('/api/reading/web'));
  await refresh.click(); await requested;
  try {
    await expect(refresh).toBeEnabled(); await expect(refresh).toHaveAttribute('aria-label', '停止加载'); await expect(refresh.locator('..').locator('.reading-tab-spinner')).toHaveCount(1);
    await expect(page.locator('.qa-pane .loading-line')).toHaveCount(0);
    await expect(page.getByRole('tab', { name: 'background.txt', exact: true })).toHaveAttribute('aria-selected', 'true');
  } finally { release(); }
  const result = await completed; expect(result.ok()).toBeTruthy(); const data = await result.json();
  expect(data.document.id).not.toBe(first.document.id);
  await expect(page.getByRole('tab', { name: 'background.txt', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { name: 'Article version 2', exact: true })).toHaveAttribute('aria-selected', 'false');
  await page.getByRole('tab', { name: 'Article version 2', exact: true }).click();
  await expect(page.getByRole('tab')).toHaveCount(3);
  await selectVersion(page, first.document.id);
  await expect(status(page)).toHaveAttribute('data-document-id', first.document.id);
});

for (const outcome of ['new', 'unchanged', 'failed'] as const) {
  test(`switching tabs during ${outcome} web refresh keeps the user's current tab`, async ({ page }) => {
    const articleKey = key(); await page.goto('/zh-CN');
    await open(page, `https://article.reading.test/article?case=${articleKey}`);
    await page.getByTestId('reading-file').first().setInputFiles({ name: 'keep-reading.txt', mimeType: 'text/plain', buffer: readingTxt(`Keep reading ${Date.now()}`) });
    const local = page.getByRole('tab', { name: 'keep-reading.txt', exact: true }); await expect(local).toHaveAttribute('aria-selected', 'true');
    const web = page.getByRole('tab', { name: 'Article version 1', exact: true }); await web.click();
    if (outcome === 'new') await sourceState(page.request, { key: articleKey, version: 2 });
    if (outcome === 'failed') await sourceState(page.request, { key: articleKey, offline: true });
    let release!: () => void, arrived!: () => void;
    const hold = new Promise<void>(resolve => { release = resolve; });
    const requested = new Promise<void>(resolve => { arrived = resolve; });
    await page.route('**/api/reading/web', async route => { arrived(); await hold; await route.continue(); });
    const response = page.waitForResponse(response => response.url().endsWith('/api/reading/web'));
    const refresh = web.locator('..').getByTestId('reading-tab-refresh'); await refresh.click(); await requested;
    try {
      await expect(refresh).toHaveAttribute('aria-label', '停止加载'); await expect(local).toBeEnabled(); await expect(web).toBeEnabled();
      await local.click(); await expect(local).toHaveAttribute('aria-selected', 'true');
      await local.press('Home'); await expect(web).toHaveAttribute('aria-selected', 'true');
      await web.press('ArrowRight'); await expect(local).toHaveAttribute('aria-selected', 'true');
      await page.getByRole('button', { name: '放大文字', exact: true }).click();
      await expect(page.getByRole('group', { name: '缩放', exact: true }).locator('span')).toHaveText('120%');
      await expect(refresh.locator('..').locator('.reading-tab-spinner')).toHaveCount(1);
      await expect(page.locator('.qa-pane .loading-line')).toHaveCount(0);
    } finally { release(); }
    expect((await response).status()).toBe(outcome === 'failed' ? 422 : 200);
    await expect(refresh).toHaveAttribute('aria-label', /刷新/);
    await expect(local).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.text-reader-document')).toContainText('Keep reading');
    await expect(page.getByRole('tab')).toHaveCount(outcome === 'new' ? 3 : 2);
    if (outcome === 'new') await expect(page.getByRole('tab', { name: 'Article version 2', exact: true })).toHaveAttribute('aria-selected', 'false');
    if (outcome === 'failed') {
      await expect(page.locator('.qa-pane').getByRole('alert')).toHaveCount(0);
      await web.click(); await expect(page.locator('.pdf-pane').getByRole('alert')).toContainText('网页抓取失败'); await local.click();
    }
    await expect(status(page)).toHaveAttribute('data-status', 'saved');
    await page.reload(); await expect(local).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('group', { name: '缩放', exact: true }).locator('span')).toHaveText('120%');
  });
}
