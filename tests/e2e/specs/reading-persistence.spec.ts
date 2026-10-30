import { test, expect, type Page, type APIRequestContext } from '@playwright/test';
import { readingPdf } from '../fixtures/reading-pdf';
import type { ReadingDocument } from '../../../libs/reading/session';

const status = (page: Page) => page.getByTestId('reading-save-state');
const uniquePdf = () => readingPdf(`Reading record ${Date.now()} ${Math.random().toString(36).slice(2)}`);
async function openFile(page: Page, buffer: Buffer, name = 'reading.pdf') {
  const previous = await page.locator('.pdf-text-layer').count() ? await page.locator('.pdf-text-layer').first().elementHandle() : null;
  const previousId = await status(page).count() ? await status(page).getAttribute('data-document-id') : null;
  const opened = page.waitForResponse(response => response.url().endsWith('/api/reading/parse'));
  await expect(page.getByTestId('reading-file').first()).toBeEnabled();
  await page.getByTestId('reading-file').first().setInputFiles({ name, mimeType: 'application/pdf', buffer });
  const response = await opened; expect(response.ok()).toBeTruthy();
  const documentId = (await response.json()).document.id;
  if (previous && documentId !== previousId) await page.waitForFunction(node => !node.isConnected, previous);
  await expect(status(page)).toBeAttached();
  await expect(page.locator('.pdf-text-layer span').first()).toBeAttached();
}
async function closeActiveFile(page: Page) {
  await page.getByRole('tab', { selected: true }).locator('..').getByRole('button').click();
}
async function selectAndGenerate(page: Page) {
  await page.evaluate(() => {
    const span = document.querySelector('.pdf-text-layer span')!;
    const range = document.createRange(); range.selectNodeContents(span);
    const selection = window.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
    span.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  await page.getByRole('menuitem', { name: '被提问' }).click();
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
  await expect(page.getByTestId('reading-load-panel').getByRole('alert')).toBeVisible();
  await page.getByRole('tab', { selected: true }).locator('..').locator('.reading-tab-close').click();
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
  await page.getByRole('menuitem', { name: '被提问' }).click();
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
  await expect(page.getByRole('tab', { name: 'keep-open.pdf', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.pdf-zoom-controls span')).toHaveText('120%');
  expect((await serverDocument(page)).id).toBe(saved.id);
  await expect.poll(async () => (await serverDocument(page)).state.currentPage).toBe(3);
  await page.getByTestId('reading-card').first().locator('textarea').fill('关闭前立即保存的修改');
  await closeActiveFile(page);
  await expect(page.locator('.pdf-viewer-shell')).toHaveCount(0);
  await expect(page.getByTestId('reading-card')).toHaveCount(0);
  const remote = await page.request.get(`/api/reading/documents/${saved.id}`);
  expect((await remote.json()).document.state.cards[0].answer).toBe('关闭前立即保存的修改');
  await page.reload();
  await expect(page.locator('.pdf-empty strong')).toBeVisible();
  await expect(page.getByRole('tab')).toHaveCount(0);
  await openFile(page, bytes);
  await expect(page.getByTestId('reading-card').first().locator('textarea')).toHaveValue('关闭前立即保存的修改');
});

test('refresh restores open files and preserves the active file', async ({ page }) => {
  await page.goto('/zh-CN'); await openFile(page, uniquePdf(), 'first.pdf');
  const first = await serverDocument(page);
  await openFile(page, uniquePdf(), 'second.pdf');
  const second = await serverDocument(page);
  await page.reload();
  await expect(page.locator('.pdf-text-layer span').first()).toBeAttached();
  await expect(page.getByRole('tab', { name: 'second.pdf', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab')).toHaveCount(2);
  expect((await serverDocument(page)).id).toBe(second.id);
  expect(second.id).not.toBe(first.id);
});

test('failed saves block closing and late generated questions cannot reopen a closed file', async ({ page }) => {
  await page.goto('/zh-CN'); await openFile(page, uniquePdf()); await selectAndGenerate(page);
  await expect(status(page)).toHaveAttribute('data-status', 'saved');
  await page.route('**/api/reading/documents/*', route => route.request().method() === 'PUT' ? route.fulfill({ status: 503, json: {} }) : route.continue());
  await page.getByTestId('reading-card').first().locator('textarea').fill('必须保留的修改');
  await expect(status(page)).toHaveAttribute('data-status', 'error');
  await closeActiveFile(page);
  await expect(page.getByRole('alert').filter({ hasText: '最新修改尚未保存' })).toBeVisible();
  await expect(page.locator('.pdf-viewer-shell')).toBeVisible();
  await page.unroute('**/api/reading/documents/*');
  await page.getByRole('button', { name: '重试保存' }).click();
  await expect(status(page)).toHaveAttribute('data-status', 'saved');
  let release!: () => void; const delayed = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/reading/questions', async route => { await delayed; await route.fulfill({ json: { questions: [{ question: '迟到的问题', referenceAnswer: '答案' }] } }).catch(() => {}); });
  await selectAndGenerateWithoutWaiting(page);
  await closeActiveFile(page); release();
  await expect(page.locator('.pdf-empty strong')).toBeVisible();
  await expect(page.getByTestId('reading-card')).toHaveCount(0);
  expect(await page.evaluate(() => sessionStorage.getItem('reading-workspace-v2'))).toBeNull();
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
  expect(await page.evaluate(() => sessionStorage.getItem('reading-workspace-v2'))).toBeNull();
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

async function openMultiple(page: Page, files: Array<{ name: string; buffer: Buffer }>) {
  await page.getByTestId('reading-file').first().setInputFiles(files.map(file => ({ ...file, mimeType: 'application/pdf' })));
  await expect(page.getByRole('tab')).toHaveCount(files.length);
  await expect(page.getByRole('tab').last()).toBeEnabled();
  await expect(page.locator('.pdf-text-layer span').first()).toBeAttached();
}
async function activateTab(page: Page, name: string) {
  await page.getByRole('tab', { name, exact: true }).click();
  await expect(page.getByRole('tab', { name, exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.pdf-text-layer span').first()).toBeAttached();
}
async function scrollToPage(page: Page, number: number) {
  await page.locator('.pdf-canvas-viewer').evaluate((root, index) => {
    root.scrollTop += root.querySelectorAll('.pdf-page')[index - 1].getBoundingClientRect().top - root.getBoundingClientRect().top;
  }, number);
  await expect.poll(async () => (await serverDocument(page)).state.currentPage).toBe(number);
}

test('multiple PDFs keep independent answers, page, zoom and selection through switches and refresh', async ({ page }) => {
  await page.goto('/zh-CN');
  await openMultiple(page, [{ name: 'alpha.pdf', buffer: uniquePdf() }, { name: 'beta.pdf', buffer: uniquePdf() }]);
  await activateTab(page, 'alpha.pdf'); await selectAndGenerate(page);
  await page.getByTestId('reading-card').first().locator('textarea').fill('只属于 alpha 的回答');
  await page.locator('.pdf-zoom-controls button').last().click(); await scrollToPage(page, 3);
  const alpha = await serverDocument(page);
  await activateTab(page, 'beta.pdf'); await selectAndGenerate(page);
  await page.getByTestId('reading-card').first().locator('textarea').fill('只属于 beta 的回答');
  await page.locator('.pdf-zoom-controls button').last().click(); await page.locator('.pdf-zoom-controls button').last().click();
  await scrollToPage(page, 2); const beta = await serverDocument(page);
  await activateTab(page, 'alpha.pdf');
  await expect(page.getByTestId('reading-card').first().locator('textarea')).toHaveValue('只属于 alpha 的回答');
  await expect(page.locator('.pdf-zoom-controls span')).toHaveText('120%');
  expect((await serverDocument(page)).state.currentPage).toBe(3);
  await expect(page.getByTestId('reading-selection-menu')).toHaveCount(0);
  await expect(status(page)).toHaveAttribute('data-status', 'saved');
  await page.reload(); await expect(page.getByRole('tab')).toHaveCount(2);
  await expect(page.getByRole('tab', { name: 'alpha.pdf', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('reading-card').first().locator('textarea')).toHaveValue('只属于 alpha 的回答');
  expect((await serverDocument(page)).id).toBe(alpha.id);
  await activateTab(page, 'beta.pdf');
  await expect(page.getByTestId('reading-card').first().locator('textarea')).toHaveValue('只属于 beta 的回答');
  await expect(page.locator('.pdf-zoom-controls span')).toHaveText('140%');
  expect((await serverDocument(page)).state.currentPage).toBe(2); expect((await serverDocument(page)).id).toBe(beta.id);
  await expect(page.locator('.pdf-viewer-shell')).toHaveCount(1);
});

test('closing a background or active file affects only that tab and preserves other files', async ({ page }) => {
  await page.goto('/zh-CN');
  await openMultiple(page, ['alpha', 'beta', 'gamma'].map(name => ({ name: `${name}.pdf`, buffer: uniquePdf() })));
  await activateTab(page, 'beta.pdf'); await selectAndGenerate(page);
  await page.getByTestId('reading-card').first().locator('textarea').fill('关闭 beta 前保存');
  const betaId = await status(page).getAttribute('data-document-id');
  await page.getByRole('button', { name: '关闭 alpha.pdf', exact: true }).click();
  await expect(page.getByRole('tab')).toHaveCount(2);
  await expect(page.getByRole('tab', { name: 'beta.pdf', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('reading-card').first().locator('textarea')).toHaveValue('关闭 beta 前保存');
  await closeActiveFile(page);
  await expect(page.getByRole('tab')).toHaveCount(1);
  await expect(page.getByRole('tab', { name: 'gamma.pdf', exact: true })).toHaveAttribute('aria-selected', 'true');
  const remote = await page.request.get(`/api/reading/documents/${betaId}`);
  expect((await remote.json()).document.state.cards[0].answer).toBe('关闭 beta 前保存');
  await page.reload(); await expect(page.getByRole('tab')).toHaveCount(1);
  await expect(page.getByRole('tab', { name: 'gamma.pdf', exact: true })).toHaveAttribute('aria-selected', 'true');
  await closeActiveFile(page); await expect(page.getByRole('tab')).toHaveCount(0);
  await expect(page.locator('.pdf-empty strong')).toBeVisible();
});

test('reopening identical content focuses its existing tab while same-name different files stay independent', async ({ page }) => {
  const bytes = uniquePdf(); await page.goto('/zh-CN'); await openFile(page, bytes, 'same.pdf');
  await selectAndGenerate(page);
  await page.getByTestId('reading-card').first().locator('textarea').fill('重复打开不能丢失的草稿');
  const original = await status(page).getAttribute('data-document-id');
  await openFile(page, bytes, 'renamed.pdf'); await expect(page.getByRole('tab')).toHaveCount(1);
  await expect(page.getByTestId('reading-card').first().locator('textarea')).toHaveValue('重复打开不能丢失的草稿');
  await openFile(page, uniquePdf(), 'same.pdf'); await expect(page.getByRole('tab')).toHaveCount(2);
  await expect(page.getByTestId('reading-card')).toHaveCount(0);
  expect(await status(page).getAttribute('data-document-id')).not.toBe(original);
  await page.getByRole('tab').first().click();
  await expect(page.getByTestId('reading-card').first().locator('textarea')).toHaveValue('重复打开不能丢失的草稿');
});

test('partial restore failures keep healthy tabs usable and legacy single-file caches upgrade', async ({ page }) => {
  await page.goto('/zh-CN'); await openFile(page, uniquePdf(), 'legacy.pdf');
  await page.evaluate(() => {
    const cached = JSON.parse(sessionStorage.getItem('reading-workspace-v2')!);
    sessionStorage.removeItem('reading-workspace-v2'); sessionStorage.setItem('reading-active-file-v1', cached.activeId);
  });
  await page.reload(); await expect(page.getByRole('tab', { name: 'legacy.pdf', exact: true })).toHaveAttribute('aria-selected', 'true');
  expect(await page.evaluate(() => sessionStorage.getItem('reading-active-file-v1'))).toBeNull();
  await openFile(page, uniquePdf(), 'retry.pdf'); const retry = await serverDocument(page);
  await openFile(page, uniquePdf(), 'steady.pdf');
  await page.route(`**/api/reading/documents/${retry.id}`, route => route.fulfill({ status: 503, json: {} }));
  await page.reload();
  await expect(page.getByRole('tab')).toHaveCount(2);
  await expect(page.getByRole('tab', { name: 'legacy.pdf', exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: '恢复上次文件' })).toBeVisible();
  await page.unroute(`**/api/reading/documents/${retry.id}`);
  await page.getByRole('button', { name: '恢复上次文件' }).click(); await expect(page.getByRole('tab')).toHaveCount(3);
  expect(await page.getByRole('tab').evaluateAll(tabs => tabs.map(tab => tab.getAttribute('aria-label')))).toEqual(['legacy.pdf', 'retry.pdf', 'steady.pdf']);
  await activateTab(page, 'retry.pdf'); expect((await serverDocument(page)).id).toBe(retry.id);
});

test('background question generation returns to its original file and never revives a closed tab', async ({ page }) => {
  await page.goto('/zh-CN'); await openMultiple(page, [{ name: 'alpha.pdf', buffer: uniquePdf() }, { name: 'beta.pdf', buffer: uniquePdf() }]);
  await activateTab(page, 'alpha.pdf');
  let release!: () => void; let gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/reading/questions', async route => { await gate; await route.fulfill({ json: { questions: [{ question: '仅属于 alpha 的问题', referenceAnswer: 'alpha answer' }] } }).catch(() => {}); });
  await selectAndGenerateWithoutWaiting(page); await activateTab(page, 'beta.pdf'); release();
  await expect(page.getByTestId('reading-card')).toHaveCount(0);
  await activateTab(page, 'alpha.pdf'); await expect(page.getByTestId('reading-card')).toHaveCount(1);
  gate = new Promise<void>(resolve => { release = resolve; });
  await selectAndGenerateWithoutWaiting(page);
  await activateTab(page, 'beta.pdf'); await page.getByRole('button', { name: '关闭 alpha.pdf', exact: true }).click(); release();
  await expect(page.getByRole('tab')).toHaveCount(1); await expect(page.getByTestId('reading-card')).toHaveCount(0);
});

test('file tabs support keyboard navigation and remain scrollable on a narrow screen', async ({ page }) => {
  const names = Array.from({ length: 6 }, (_, index) => `第${index + 1}份很长文件名的阅读材料.pdf`);
  await page.goto('/zh-CN'); await openMultiple(page, names.map(name => ({ name, buffer: uniquePdf() })));
  await page.getByRole('tab', { name: names[2], exact: true }).focus(); await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('tab', { name: names[1], exact: true })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Home'); await expect(page.getByRole('tab', { name: names[0], exact: true })).toHaveAttribute('aria-selected', 'true');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('tablist')).toBeVisible();
  expect(await page.getByRole('tablist').evaluate(root => root.scrollWidth > root.clientWidth)).toBe(true);
  await expect(page.locator('.pdf-viewer-shell')).toHaveCount(1);
});

test('scroll progress never snaps the viewport and source navigation remains explicit', async ({ page }) => {
  await page.goto('/zh-CN'); await openFile(page, uniquePdf());
  await selectAndGenerate(page);
  const card = page.getByTestId('reading-card').first();
  await card.getByRole('button', { name: '查看答案', exact: true }).click();
  const viewer = page.locator('.pdf-canvas-viewer');
  for (const number of [2, 3, 2, 1]) {
    const target = await viewer.evaluate((root, number) => {
      const target = root.querySelectorAll('.pdf-page')[number - 1];
      root.scrollTop += target.getBoundingClientRect().top - root.getBoundingClientRect().top + 150;
      return root.scrollTop;
    }, number);
    await expect.poll(async () => (await serverDocument(page)).state.currentPage).toBe(number);
    expect(Math.abs(await viewer.evaluate(root => root.scrollTop) - target)).toBeLessThanOrEqual(1);
  }
  await scrollToPage(page, 2);
  await expect.poll(async () => (await serverDocument(page)).state.currentPage).toBe(2);
  // Explicit navigation returns from another page and can repeat on the same page.
  await card.getByRole('button', { name: '原文第 1 页', exact: true }).click();
  await expect.poll(() => viewer.evaluate(root => { const range = [...(CSS as any).highlights.get('reading-focus')][0] as Range; return Math.abs(range.getBoundingClientRect().top - root.getBoundingClientRect().top - 24); })).toBeLessThanOrEqual(1);
  await viewer.evaluate(root => { root.scrollTop = 150; });
  await card.getByRole('button', { name: '原文第 1 页', exact: true }).click();
  await expect.poll(() => viewer.evaluate(root => { const range = [...(CSS as any).highlights.get('reading-focus')][0] as Range; return Math.abs(range.getBoundingClientRect().top - root.getBoundingClientRect().top - 24); })).toBeLessThanOrEqual(1);
  await viewer.evaluate(root => { root.scrollTop = 150; });
  await expect.poll(() => viewer.evaluate(root => root.scrollTop)).toBe(150);
});

test('reader hides redundant controls and gives all card actions matching dimensions and styles', async ({ page }) => {
  await page.goto('/zh-CN'); await openFile(page, uniquePdf());
  await expect(page.locator('.simple-header input')).toHaveCount(0);
  await expect(page.locator('.qa-heading small')).toHaveCount(0);
  await expect(page.getByTestId('close-reading-file')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '关闭 reading.pdf', exact: true })).toBeVisible();
  await expect(status(page)).toHaveAttribute('data-status', 'saved');
  await expect(status(page)).toBeHidden();
  await expect(page.locator('.qa-pane')).not.toContainText('访客记录保留在当前浏览器');
  await expect(page.locator('.qa-pane')).not.toContainText('已恢复上次阅读记录');
  await selectAndGenerate(page);
  const card = page.getByTestId('reading-card').first();
  await expect(card.getByRole('button', { name: '提交答案', exact: true })).toBeDisabled();
  await card.locator('textarea').fill('自己的理解');
  const styles = await card.locator('.card-actions button').evaluateAll(buttons => buttons.map(button => {
    const rect = button.getBoundingClientRect(), style = getComputedStyle(button), icon = button.querySelector('svg')!.getBoundingClientRect();
    return { width: Math.round(rect.width), height: rect.height, y: rect.y, background: style.backgroundColor, border: style.border, radius: style.borderRadius, padding: style.padding, margin: style.margin, iconWidth: icon.width, iconHeight: icon.height };
  }));
  expect(styles).toHaveLength(4);
  expect(styles[0]).toEqual(styles[1]); expect(styles[1]).toEqual(styles[2]); expect(styles[2]).toEqual(styles[3]);
});

test('long PDFs allocate only nearby bitmaps and keep distant pages selectable after rapid zoom', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/zh-CN'); await openFile(page, readingPdf(`Long book ${Date.now()}`, 150));
  const viewer = page.locator('.pdf-canvas-viewer');
  await expect(viewer.locator('.pdf-page')).toHaveCount(150);
  const allocated = () => viewer.locator('canvas').evaluateAll(canvases => canvases.filter(canvas => canvas.width > 0).length);
  await expect.poll(allocated).toBeGreaterThan(0);
  expect(await allocated()).toBeLessThanOrEqual(5);
  const initialGeometry = await viewer.locator('.pdf-page').evaluateAll(pages => pages.map(page => (page as HTMLElement).offsetHeight));
  // Multiple changes in one gesture burst should only paint the final resolution.
  await viewer.evaluate(root => {
    for (let i = 0; i < 12; i++) root.dispatchEvent(new WheelEvent('wheel', { deltaY: -15, ctrlKey: true, bubbles: true, cancelable: true }));
  });
  await expect.poll(async () => Number(await viewer.locator('.pdf-page canvas').first().getAttribute('data-render-scale'))).toBeGreaterThan(1.75);
  expect(await allocated()).toBeLessThanOrEqual(5);
  await viewer.evaluate(root => {
    const target = root.querySelectorAll('.pdf-page')[79];
    root.scrollTop += target.getBoundingClientRect().top - root.getBoundingClientRect().top;
  });
  const farPage = viewer.locator('.pdf-page[data-page="80"]');
  await expect(farPage.locator('.pdf-text-layer span').first()).toBeAttached();
  await expect.poll(async () => (await serverDocument(page)).state.currentPage).toBe(80);
  await expect.poll(() => viewer.locator('.pdf-page canvas').first().evaluate(canvas => (canvas as HTMLCanvasElement).width)).toBe(0);
  expect(await allocated()).toBeLessThanOrEqual(5);
  expect(await viewer.locator('.pdf-page').evaluateAll(pages => pages.map(page => (page as HTMLElement).offsetHeight))).toEqual(initialGeometry);
  const bounds = await farPage.locator('canvas').evaluate(canvas => ({ bitmap: (canvas as HTMLCanvasElement).width, displayed: canvas.getBoundingClientRect().width, dpr: devicePixelRatio }));
  expect(bounds.bitmap).toBeCloseTo(bounds.displayed * bounds.dpr, 0);
  await farPage.locator('.pdf-text-layer span').first().evaluate(span => {
    const range = document.createRange(); range.selectNodeContents(span);
    window.getSelection()!.removeAllRanges(); window.getSelection()!.addRange(range);
    span.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  expect(await page.evaluate(() => window.getSelection()?.toString())).toContain('page 80');
  await expect(page.getByTestId('reading-quiz-action')).toBeVisible();
  await viewer.evaluate(root => { root.scrollTop = 0; });
  await expect(viewer.locator('.pdf-page[data-page="1"] .pdf-text-layer span').first()).toBeAttached();
  await expect.poll(async () => (await serverDocument(page)).state.currentPage).toBe(1);
  expect(await allocated()).toBeLessThanOrEqual(5);
  expect(errors).toEqual([]);
});

test('zoom preserves the mouse anchor on a distant page through continuous zoom and horizontal scrolling', async ({ page }) => {
  await page.goto('/zh-CN'); await openFile(page, readingPdf(`Anchor book ${Date.now()}`, 150));
  const viewer = page.locator('.pdf-canvas-viewer');
  for (let i = 0; i < 3; i++) await page.locator('.pdf-zoom-controls button').last().click();
  const anchor = await viewer.evaluate(root => {
    const target = root.querySelectorAll('.pdf-page')[79];
    root.scrollTop += target.getBoundingClientRect().top - root.getBoundingClientRect().top + 60;
    root.scrollLeft = 60;
    const bounds = root.getBoundingClientRect(), rect = target.getBoundingClientRect();
    const point = { x: bounds.left + root.clientWidth * .6, y: bounds.top + root.clientHeight * .5 };
    return { point, x: (point.x - rect.left) / rect.width, y: (point.y - rect.top) / rect.height };
  });
  const drift = () => viewer.evaluate((root, anchor) => {
    const rect = root.querySelectorAll('.pdf-page')[79].getBoundingClientRect();
    return Math.max(Math.abs(rect.left + anchor.x * rect.width - anchor.point.x), Math.abs(rect.top + anchor.y * rect.height - anchor.point.y));
  }, anchor);
  for (const deltaY of [-50, -30, 30, 50]) {
    await viewer.evaluate((root, { deltaY, point }) => root.dispatchEvent(new WheelEvent('wheel', {
      deltaY, ctrlKey: true, clientX: point.x, clientY: point.y, bubbles: true, cancelable: true,
    })), { deltaY, point: anchor.point });
    await expect.poll(drift).toBeLessThan(2);
  }
  // Consecutive native events can arrive before React commits any render.
  await viewer.evaluate((root, point) => {
    for (const deltaY of [-10, -10, -10, 10, 10, 10]) root.dispatchEvent(new WheelEvent('wheel', {
      deltaY, ctrlKey: true, clientX: point.x, clientY: point.y, bubbles: true, cancelable: true,
    }));
  }, anchor.point);
  await expect.poll(drift).toBeLessThan(3);
  await expect.poll(async () => (await serverDocument(page)).state.currentPage).toBe(80);
  await expect(viewer.locator('.pdf-page[data-page="80"] .pdf-text-layer span').first()).toBeAttached();
});

test('toolbar zoom preserves the reading viewport center instead of the top of the document', async ({ page }) => {
  await page.goto('/zh-CN'); await openFile(page, readingPdf(`Toolbar anchor ${Date.now()}`, 60));
  const viewer = page.locator('.pdf-canvas-viewer');
  const anchor = await viewer.evaluate(root => {
    const target = root.querySelectorAll('.pdf-page')[39];
    root.scrollTop += target.getBoundingClientRect().top - root.getBoundingClientRect().top + 60;
    const bounds = root.getBoundingClientRect(), rect = target.getBoundingClientRect();
    const y = bounds.top + root.clientHeight / 2;
    return { fraction: (y - rect.top) / rect.height, y };
  });
  for (const direction of ['last', 'last', 'first', 'first'] as const) {
    await page.locator('.pdf-zoom-controls button')[direction]().click();
    await expect.poll(() => viewer.evaluate((root, anchor) => {
      const rect = root.querySelectorAll('.pdf-page')[39].getBoundingClientRect();
      return Math.abs(rect.top + anchor.fraction * rect.height - anchor.y);
    }, anchor)).toBeLessThan(2);
  }
  await expect.poll(async () => (await serverDocument(page)).state.currentPage).toBe(40);
});
