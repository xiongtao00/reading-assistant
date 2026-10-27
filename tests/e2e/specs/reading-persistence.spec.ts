import { test, expect, type Page, type APIRequestContext } from '@playwright/test';
import { readingPdf } from '../fixtures/reading-pdf';
import type { ReadingDocument } from '../../../libs/reading/session';

const status = (page: Page) => page.getByTestId('reading-save-state');
const uniquePdf = () => readingPdf(`Reading record ${Date.now()} ${Math.random().toString(36).slice(2)}`);
async function openFile(page: Page, buffer: Buffer, name = 'reading.pdf') {
  const previous = await page.locator('.pdf-text-layer').count() ? await page.locator('.pdf-text-layer').first().elementHandle() : null;
  const opened = page.waitForResponse(response => response.url().endsWith('/api/reading/parse'));
  await page.getByTestId('reading-file').first().setInputFiles({ name, mimeType: 'application/pdf', buffer });
  expect((await opened).ok()).toBeTruthy();
  if (previous) await page.waitForFunction(node => !node.isConnected, previous);
  await expect(status(page)).toBeVisible();
  await expect(page.locator('.pdf-text-layer span').first()).toBeAttached();
}
async function selectAndGenerate(page: Page) {
  await page.evaluate(() => {
    const span = document.querySelector('.pdf-text-layer span')!;
    const range = document.createRange(); range.selectNodeContents(span);
    const selection = window.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
    span.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  await page.getByRole('button', { name: '根据选中内容生成问题' }).click();
  await expect(page.getByTestId('reading-card').first()).toBeVisible();
}
async function serverDocument(page: Page): Promise<ReadingDocument> {
  const id = await status(page).getAttribute('data-document-id');
  const response = await page.request.get(`/api/reading/documents/${id}`);
  expect(response.ok()).toBeTruthy();
  return (await response.json()).document;
}
async function apiOpen(request: APIRequestContext, buffer: Buffer, name = 'reading.pdf') {
  const response = await request.post('/api/reading/parse', { data: buffer, headers: { 'Content-Type': 'application/pdf', 'X-File-Name': encodeURIComponent(name) } });
  expect(response.ok()).toBeTruthy();
  return (await response.json()).document as ReadingDocument;
}

test.beforeEach(async ({ page }) => {
  await page.route('**/api/reading/questions', route => route.fulfill({ json: { questions: Array.from({ length: 3 }, () => ({ question: '这段文字的核心观点是什么？', referenceAnswer: '请用自己的话解释原文。' })) } }));
});

test('restores answers, independent same-text cards, progress, zoom and card states after rename', async ({ page }) => {
  const bytes = uniquePdf(); await page.goto('/zh-CN'); await openFile(page, bytes);
  await selectAndGenerate(page);
  const cards = page.getByTestId('reading-card');
  await expect(cards).toHaveCount(3);
  await cards.nth(0).locator('textarea').fill('已提交的答案');
  await cards.nth(0).getByRole('button', { name: '提交答案', exact: true }).click();
  await cards.nth(0).getByRole('button', { name: '查看答案', exact: true }).click();
  await cards.nth(0).getByRole('button', { name: '取消收藏', exact: true }).click();
  await cards.nth(1).locator('textarea').fill('尚未提交的回答草稿');
  await cards.nth(2).getByRole('button', { name: '关闭问题卡片' }).click();
  await page.locator('.pdf-zoom-controls button').last().click();
  await page.locator('.pdf-zoom-controls button').last().click();
  await page.locator('.pdf-canvas-viewer').evaluate(root => {
    const target = root.querySelectorAll('.pdf-page')[2];
    root.scrollTop += target.getBoundingClientRect().top - root.getBoundingClientRect().top;
  });
  await expect.poll(async () => (await serverDocument(page)).state.currentPage).toBe(3);
  await expect(status(page)).toHaveAttribute('data-status', 'saved');
  const saved = await serverDocument(page);
  expect(saved.state.cards).toHaveLength(3);
  expect(new Set(saved.state.cards.map(card => card.id)).size).toBe(3);
  expect(saved.state.scale).toBe(1.75);
  await page.reload(); await openFile(page, bytes, 'renamed.pdf');
  await expect(cards).toHaveCount(2);
  await expect(cards.nth(0).locator('textarea')).toHaveValue('已提交的答案');
  await expect(cards.nth(0).locator('textarea')).toBeDisabled();
  await expect(cards.nth(0).getByRole('button', { name: '隐藏答案', exact: true })).toBeVisible();
  await expect(cards.nth(0).getByRole('button', { name: '收藏问题', exact: true })).toBeVisible();
  await expect(cards.nth(1).locator('textarea')).toHaveValue('尚未提交的回答草稿');
  await expect(page.locator('.pdf-zoom-controls span')).toHaveText('140%');
  await expect.poll(async () => (await serverDocument(page)).state.currentPage).toBe(3);
  expect((await serverDocument(page)).id).toBe(saved.id);
  // Reopening without a full reload must observe the newly created page nodes too.
  await openFile(page, bytes, 'same-copy.pdf');
  await page.locator('.pdf-canvas-viewer').evaluate(root => { root.scrollTop = 0; });
  await expect.poll(async () => (await serverDocument(page)).state.currentPage).toBe(1);
  await openFile(page, uniquePdf(), 'renamed.pdf');
  await expect(cards).toHaveCount(0);
  expect((await serverDocument(page)).id).not.toBe(saved.id);
});

test('failed saves keep an answer draft across reload and recover on retry', async ({ page }) => {
  const bytes = uniquePdf(); await page.goto('/zh-CN'); await openFile(page, bytes); await selectAndGenerate(page);
  await expect(status(page)).toHaveAttribute('data-status', 'saved');
  await page.route('**/api/reading/documents/*', route => route.request().method() === 'PUT' ? route.fulfill({ status: 503, json: { code: 'storage_unavailable' } }) : route.continue());
  await page.getByTestId('reading-card').first().locator('textarea').fill('断网时的回答也必须保留');
  await expect(status(page)).toHaveAttribute('data-status', 'error');
  // A real reload retains the tab-local draft; beforeunload is handled explicitly.
  page.on('dialog', dialog => dialog.accept());
  await page.reload(); await openFile(page, bytes, 'offline-renamed.pdf');
  await expect(page.getByTestId('reading-card').first().locator('textarea')).toHaveValue('断网时的回答也必须保留');
  await expect(status(page)).toHaveAttribute('data-status', 'error');
  await page.unroute('**/api/reading/documents/*');
  await page.getByRole('button', { name: '重试保存' }).click();
  await expect(status(page)).toHaveAttribute('data-status', 'saved');
  expect((await serverDocument(page)).state.cards[0].answer).toBe('断网时的回答也必须保留');
});

test('stale revisions preserve local drafts until explicitly loading the server version', async ({ page }) => {
  await page.goto('/zh-CN'); await openFile(page, uniquePdf()); await selectAndGenerate(page);
  await expect(status(page)).toHaveAttribute('data-status', 'saved');
  const document = await serverDocument(page);
  const state = { ...document.state, cards: document.state.cards.map((card, index) => ({ ...card, answer: index === 0 ? '另一标签页的答案' : card.answer })) };
  const update = await page.request.put(`/api/reading/documents/${document.id}`, { data: { revision: document.revision, state } });
  expect(update.ok()).toBeTruthy();
  await page.getByTestId('reading-card').first().locator('textarea').fill('本地未保存的不同答案');
  await expect(status(page)).toHaveAttribute('data-status', 'conflict');
  expect((await serverDocument(page)).state.cards[0].answer).toBe('另一标签页的答案');
  await expect(page.getByTestId('reading-card').first().locator('textarea')).toHaveValue('本地未保存的不同答案');
  await page.getByRole('button', { name: '加载服务端版本' }).click();
  await expect(status(page)).toHaveAttribute('data-status', 'saved');
  await expect(page.getByTestId('reading-card').first().locator('textarea')).toHaveValue('另一标签页的答案');
});

test('late question responses and failed file opens never overwrite the active document', async ({ page }) => {
  await page.goto('/zh-CN'); const bytes = uniquePdf(); await openFile(page, bytes);
  let release!: () => void; const waiting = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/reading/questions', async route => { await waiting; await route.fulfill({ json: { questions: [{ question: '旧文件的问题', referenceAnswer: '旧文件' }] } }).catch(() => {}); });
  await selectAndGenerateWithoutWaiting(page);
  await openFile(page, uniquePdf(), 'another.pdf');
  release(); await page.waitForTimeout(200);
  await expect(page.getByTestId('reading-card')).toHaveCount(0);
  await page.unroute('**/api/reading/questions');
  await page.route('**/api/reading/questions', route => route.fulfill({ json: { questions: [{ question: '当前文件问题', referenceAnswer: '参考答案' }] } }));
  await selectAndGenerate(page);
  await expect(status(page)).toHaveAttribute('data-status', 'saved');
  await page.getByTestId('reading-file').first().setInputFiles({ name: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('not a PDF') });
  await expect(page.getByRole('alert').filter({ hasText: '文件打开失败' })).toBeVisible();
  await page.getByTestId('reading-card').first().locator('textarea').fill('打开失败后仍然能够编辑');
  await expect(status(page)).toHaveAttribute('data-status', 'saved');
  expect((await serverDocument(page)).state.cards[0].answer).toBe('打开失败后仍然能够编辑');
});
async function selectAndGenerateWithoutWaiting(page: Page) {
  await page.evaluate(() => {
    const span = document.querySelector('.pdf-text-layer span')!; const range = document.createRange(); range.selectNodeContents(span);
    const selection = window.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
    span.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  await page.getByRole('button', { name: '根据选中内容生成问题' }).click();
}

test('guest document APIs enforce ownership, revisions, validation and same-origin writes', async ({ browser, baseURL }) => {
  const first = await browser.newContext({ baseURL }); const second = await browser.newContext({ baseURL });
  try {
    const bytes = uniquePdf(); const mine = await apiOpen(first.request, bytes);
    const theirs = await apiOpen(second.request, bytes); expect(theirs.id).not.toBe(mine.id);
    expect((await second.request.get(`/api/reading/documents/${mine.id}`)).status()).toBe(404);
    expect((await second.request.put(`/api/reading/documents/${mine.id}`, { data: { revision: 0, state: mine.state } })).status()).toBe(404);
    const api = `/api/reading/documents/${mine.id}`;
    expect((await first.request.put(api, { data: { revision: 0, state: { ...mine.state, currentPage: 0 } } })).status()).toBe(400);
    expect((await first.request.put(api, { data: { revision: 0, state: mine.state }, headers: { Origin: 'https://other.example' } })).status()).toBe(403);
    expect((await first.request.put(api, { data: { revision: 0, state: { ...mine.state, currentPage: 2 } } })).status()).toBe(200);
    expect((await first.request.put(api, { data: { revision: 0, state: mine.state } })).status()).toBe(409);
    const books = await second.request.get('/api/reading/books'); expect((await books.json()).books.map((book: ReadingDocument) => book.id)).toEqual([theirs.id]);
  } finally { await first.close(); await second.close(); }
});

test('logged-in accounts keep documents isolated from other accounts and guests', async ({ browser, baseURL }) => {
  const first = await browser.newContext({ baseURL }); const second = await browser.newContext({ baseURL }); const guest = await browser.newContext({ baseURL });
  try {
    for (const [index, context] of [first, second].entries()) {
      const response = await context.request.post('/api/auth/sign-up/email', { headers: { Origin: baseURL! }, data: { name: 'Reading E2E', email: `e2e-reading-${Date.now()}-${index}@example.com`, password: 'ReadingTest123!' } });
      expect(response.ok()).toBeTruthy();
      const session = await context.request.get('/api/auth/get-session'); expect((await session.json())?.user).toBeTruthy();
    }
    const bytes = uniquePdf(); const mine = await apiOpen(first.request, bytes);
    const theirs = await apiOpen(second.request, bytes); const anonymous = await apiOpen(guest.request, bytes);
    expect(new Set([mine.id, theirs.id, anonymous.id]).size).toBe(3);
    for (const context of [second, guest]) {
      expect((await context.request.get(`/api/reading/documents/${mine.id}`)).status()).toBe(404);
      expect((await context.request.put(`/api/reading/documents/${mine.id}`, { data: { revision: 0, state: mine.state } })).status()).toBe(404);
    }
  } finally { await first.close(); await second.close(); await guest.close(); }
});

test('refresh restores the active file automatically; closing saves edits and stays closed', async ({ page }) => {
  const bytes = uniquePdf(); await page.goto('/zh-CN'); await openFile(page, bytes, 'keep-open.pdf');
  await selectAndGenerate(page);
  await page.getByTestId('reading-card').first().locator('textarea').fill('刷新后自动恢复的答案');
  await page.locator('.pdf-zoom-controls button').last().click();
  await page.locator('.pdf-canvas-viewer').evaluate(root => {
    root.scrollTop += root.querySelectorAll('.pdf-page')[2].getBoundingClientRect().top - root.getBoundingClientRect().top;
  });
  await expect.poll(async () => (await serverDocument(page)).state.currentPage).toBe(3);
  await expect(status(page)).toHaveAttribute('data-status', 'saved');
  const saved = await serverDocument(page);
  await page.reload();
  await expect(page.getByTestId('reading-card').first().locator('textarea')).toHaveValue('刷新后自动恢复的答案');
  await expect(page.locator('.pdf-text-layer span').first()).toBeAttached();
  await expect(page.locator('.qa-heading small')).toHaveText('keep-open.pdf');
  await expect(page.locator('.pdf-zoom-controls span')).toHaveText('120%');
  expect((await serverDocument(page)).id).toBe(saved.id);
  await expect.poll(async () => (await serverDocument(page)).state.currentPage).toBe(3);
  await page.getByTestId('reading-card').first().locator('textarea').fill('关闭前立即保存的修改');
  await page.getByTestId('close-reading-file').click();
  await expect(page.locator('.pdf-viewer-shell')).toHaveCount(0);
  await expect(page.getByTestId('reading-card')).toHaveCount(0);
  const remote = await page.request.get(`/api/reading/documents/${saved.id}`);
  expect((await remote.json()).document.state.cards[0].answer).toBe('关闭前立即保存的修改');
  await page.reload();
  await expect(page.locator('.pdf-empty strong')).toBeVisible();
  await expect(page.getByTestId('close-reading-file')).toHaveCount(0);
  await openFile(page, bytes);
  await expect(page.getByTestId('reading-card').first().locator('textarea')).toHaveValue('关闭前立即保存的修改');
});

test('refresh restores only the most recently opened file in the current tab', async ({ page }) => {
  await page.goto('/zh-CN'); await openFile(page, uniquePdf(), 'first.pdf');
  const first = await serverDocument(page);
  await openFile(page, uniquePdf(), 'second.pdf');
  const second = await serverDocument(page);
  await page.reload();
  await expect(page.locator('.pdf-text-layer span').first()).toBeAttached();
  await expect(page.locator('.qa-heading small')).toHaveText('second.pdf');
  expect((await serverDocument(page)).id).toBe(second.id);
  expect(second.id).not.toBe(first.id);
});

test('failed saves block closing and late generated questions cannot reopen a closed file', async ({ page }) => {
  await page.goto('/zh-CN'); await openFile(page, uniquePdf()); await selectAndGenerate(page);
  await expect(status(page)).toHaveAttribute('data-status', 'saved');
  await page.route('**/api/reading/documents/*', route => route.request().method() === 'PUT' ? route.fulfill({ status: 503, json: {} }) : route.continue());
  await page.getByTestId('reading-card').first().locator('textarea').fill('必须保留的修改');
  await expect(status(page)).toHaveAttribute('data-status', 'error');
  await page.getByTestId('close-reading-file').click();
  await expect(page.getByRole('alert').filter({ hasText: '最新修改尚未保存' })).toBeVisible();
  await expect(page.locator('.pdf-viewer-shell')).toBeVisible();
  await page.unroute('**/api/reading/documents/*');
  await page.getByRole('button', { name: '重试保存' }).click();
  await expect(status(page)).toHaveAttribute('data-status', 'saved');
  let release!: () => void; const delayed = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/reading/questions', async route => { await delayed; await route.fulfill({ json: { questions: [{ question: '迟到的问题', referenceAnswer: '答案' }] } }).catch(() => {}); });
  await page.getByRole('button', { name: '根据选中内容生成问题' }).click();
  await page.getByTestId('close-reading-file').click(); release();
  await expect(page.locator('.pdf-empty strong')).toBeVisible();
  await expect(page.getByTestId('reading-card')).toHaveCount(0);
  expect(await page.evaluate(() => sessionStorage.getItem('reading-active-file-v1'))).toBeNull();
});

test('cache restoration can retry after a server failure and never bypasses ownership', async ({ page, context }) => {
  await page.goto('/zh-CN'); await openFile(page, uniquePdf());
  await page.route('**/api/reading/documents/*', route => route.fulfill({ status: 503, json: {} }));
  await page.reload();
  await expect(page.getByRole('button', { name: '恢复上次文件' })).toBeVisible();
  await expect(page.locator('.pdf-viewer-shell')).toHaveCount(0);
  await page.unroute('**/api/reading/documents/*');
  await page.getByRole('button', { name: '恢复上次文件' }).click();
  await expect(page.locator('.pdf-text-layer span').first()).toBeAttached();
  await context.clearCookies();
  await page.reload();
  await expect(page.getByRole('alert').filter({ hasText: '上次打开的文件恢复失败' })).toBeVisible();
  await expect(page.locator('.pdf-viewer-shell')).toHaveCount(0);
  expect(await page.evaluate(() => sessionStorage.getItem('reading-active-file-v1'))).toBeNull();
});

test('unavailable browser file storage warns without preventing normal reading', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'indexedDB', { configurable: true, get() { throw new Error('Storage blocked'); } }));
  await page.goto('/zh-CN'); await openFile(page, uniquePdf());
  await expect(page.getByRole('status').filter({ hasText: '当前浏览器无法缓存文件' })).toBeVisible();
  await expect(page.locator('.pdf-viewer-shell')).toBeVisible();
  await page.reload();
  await expect(page.locator('.pdf-empty strong')).toBeVisible();
  await expect(page.locator('.pdf-viewer-shell')).toHaveCount(0);
});
