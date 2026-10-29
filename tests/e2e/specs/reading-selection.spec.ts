import { test, expect, type Page } from '@playwright/test';
import { readingPdf } from '../fixtures/reading-pdf';
import { readingTxt, readingMarkdown, readingEpub } from '../fixtures/reading-text';
import { readingDocx } from '../fixtures/reading-docx';
const saveState = (page: Page) => page.getByTestId('reading-save-state');
async function select(page: Page, pdf = false, point = { x: 400, y: 300 }) {
  const source = page.locator(pdf ? '.pdf-text-layer span' : '[data-paragraph="2"] p').first(); await expect(source).toBeVisible();
  await source.evaluate((element, point) => {
    const range = document.createRange(); range.selectNodeContents(element);
    const selection = window.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
    element.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: point.x, clientY: point.y }));
  }, point);
  await expect(page.getByTestId('reading-selection-menu')).toBeVisible();
}
for (const format of ['pdf', 'txt', 'md', 'epub', 'docx', 'web'] as const) test(`${format}: selection menu marks, asks AI, quizzes and restores independent state`, async ({ page }) => {
  const label = `Selection ${format} ${Date.now()}`;
  const buffer = format === 'pdf' ? readingPdf(label) : format === 'txt' ? readingTxt(label) : format === 'md' ? readingMarkdown(label) : format === 'epub' ? readingEpub(label) : readingDocx(label);
  const file = { name: `selection.${format}`, mimeType: 'application/octet-stream', buffer };
  await page.route('https://example.invalid/**', route => route.abort());
  await page.route('**/api/reading/questions', route => route.fulfill({ json: { questions: Array.from({ length: 3 }, (_, i) => ({ question: `Quiz ${i}`, referenceAnswer: 'Reference' })) } }));
  let answerRequests = 0;
  await page.route('**/api/reading/answer', async route => {
    answerRequests++; const { documentId, cardId } = route.request().postDataJSON();
    const result = await page.request.get(`/api/reading/documents/${documentId}`); const card = (await result.json()).document.state.cards.find((card: { id: string }) => card.id === cardId);
    expect(card.question).toBe('What does this passage mean?'); expect(card.mode).toBe('ask'); expect(card.sourceText).toBeTruthy();
    await route.fulfill(answerRequests === 1 ? { status: 503, json: { code: 'answer_failed' } } : { json: { answer: 'A grounded answer based on this passage.' } });
  });
  await page.goto('/zh-CN'); await expect(page.getByTestId('reading-file').first()).toBeEnabled();
  const open = async () => {
    if (format === 'web') { await page.getByRole('button', { name: '打开网页', exact: true }).click(); await page.getByTestId('reading-url').fill(`https://article.reading.test/article?case=${encodeURIComponent(label)}`); await page.getByTestId('reading-url').press('Enter'); }
    else await page.getByTestId('reading-file').first().setInputFiles(file);
  };
  await open(); await select(page, format === 'pdf');
  await expect(page.getByRole('menuitem')).toHaveText(['标记', '提问', '被提问']);
  await page.getByRole('menuitem', { name: '标记', exact: true }).click();
  const host = page.locator(format === 'pdf' ? '.pdf-canvas-viewer' : '.text-reader-scroll');
  await expect(host).toHaveAttribute('data-mark-highlights', '1'); await expect(page.getByTestId('reading-card')).toHaveCount(0);
  await select(page, format === 'pdf'); await page.getByRole('menuitem', { name: '提问', exact: true }).click();
  await page.getByRole('textbox', { name: '输入你的问题', exact: true }).fill('What does this passage mean?');
  await page.getByRole('button', { name: '生成答案', exact: true }).click();
  await expect(page.getByTestId('reading-card').getByRole('alert')).toContainText('生成答案失败');
  await page.getByRole('button', { name: '生成答案', exact: true }).click();
  await expect(page.getByTestId('reading-ai-answer')).toHaveText('A grounded answer based on this passage.');
  await expect(page.getByRole('textbox', { name: '输入你的问题', exact: true })).toHaveCount(0);
  await expect(host).toHaveAttribute('data-question-highlights', '1');
  await select(page, format === 'pdf'); await page.getByRole('menuitem', { name: '被提问', exact: true }).click();
  await expect(page.getByTestId('reading-card')).toHaveCount(4);
  await expect(page.locator('.qa-pane').getByTestId('reading-quiz-action')).toHaveCount(0);
  for (const card of await page.getByTestId('reading-card').all()) await card.getByRole('button', { name: '取消收藏', exact: true }).click();
  await expect(host).toHaveAttribute('data-question-highlights', '0'); await expect(host).toHaveAttribute('data-mark-highlights', '1');
  await expect(saveState(page)).toHaveAttribute('data-status', 'saved'); await page.reload();
  await expect(page.getByTestId('reading-card')).toHaveCount(4); await expect(page.getByTestId('reading-ai-answer')).toBeVisible(); await expect(host).toHaveAttribute('data-mark-highlights', '1');
  await expect(saveState(page)).toHaveAttribute('data-status', 'saved'); await page.getByRole('tab', { selected: true }).locator('..').locator('.reading-tab-close').click(); await open();
  await expect(host).toHaveAttribute('data-mark-highlights', '1');
  await select(page, format === 'pdf'); await page.getByRole('menuitem', { name: '取消标记', exact: true }).click(); await expect(host).toHaveAttribute('data-mark-highlights', '0');
});

test('selection menu stays on screen, supports keyboard and dismisses on scroll and Escape', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto('/zh-CN'); await expect(page.getByTestId('reading-file').first()).toBeEnabled();
  await page.getByTestId('reading-file').first().setInputFiles({ name: 'menu.txt', mimeType: 'text/plain', buffer: readingTxt(`Menu ${Date.now()}`) });
  await select(page, false, { x: 386, y: 838 });
  const menu = page.getByTestId('reading-selection-menu'), box = (await menu.boundingBox())!; expect(box.x + box.width).toBeLessThanOrEqual(383); expect(box.y + box.height).toBeLessThanOrEqual(837);
  await page.keyboard.press('ArrowRight'); await expect(page.getByRole('menuitem', { name: '提问', exact: true })).toBeFocused();
  await page.keyboard.press('Escape'); await expect(menu).toHaveCount(0);
  await select(page); await page.locator('.text-reader-scroll').evaluate(root => { root.scrollTop += 80; }); await expect(menu).toHaveCount(0);
});

test('manual answer endpoint checks saved questions, ownership and same-origin writes', async ({ page, playwright }) => {
  await page.goto('/zh-CN'); await expect(page.getByTestId('reading-file').first()).toBeEnabled();
  await page.getByTestId('reading-file').first().setInputFiles({ name: 'permissions.txt', mimeType: 'text/plain', buffer: readingTxt(`Permissions ${Date.now()}`) });
  await select(page); await page.getByRole('menuitem', { name: '提问', exact: true }).click();
  await expect(page.getByTestId('reading-card')).toHaveCount(1);
  await expect(saveState(page)).toHaveAttribute('data-status', 'saved');
  const cardId = await page.getByTestId('reading-card').getAttribute('data-card-id');
  const documentId = await saveState(page).getAttribute('data-document-id');
  expect(documentId).toBeTruthy();
  const origin = new URL(page.url()).origin;
  const payload = { documentId, cardId };
  expect((await page.request.post('/api/reading/answer', { data: payload, headers: { origin } })).status()).toBe(400);
  expect((await page.request.post('/api/reading/answer', { data: payload, headers: { origin: 'https://other.invalid' } })).status()).toBe(403);
  const other = await playwright.request.newContext({ baseURL: origin });
  try { expect((await other.post('/api/reading/answer', { data: payload, headers: { origin } })).status()).toBe(404); }
  finally { await other.dispose(); }
});
