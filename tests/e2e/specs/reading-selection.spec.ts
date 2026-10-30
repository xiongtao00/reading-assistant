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
  await expect(page.getByTestId('reading-card').getByRole('button', { name: '收藏问题', exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: '输入你的问题', exact: true }).fill('What does this passage mean?');
  await page.getByRole('button', { name: '生成答案', exact: true }).click();
  await expect(page.getByTestId('reading-card').getByRole('alert')).toContainText('生成答案失败');
  await expect(page.getByTestId('reading-card').getByRole('button', { name: '收藏问题', exact: true })).toBeVisible();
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

for (const width of [1280, 390]) test(`manual question bubbles render safe Markdown and preserve quiz cards at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  const answer = '## Brief answer\n\n**Key point** and *context*.\n\n- First\n- Second\n\n> Evidence\n\n```js\n' + 'const longLine = "' + 'x'.repeat(180) + '";\n```\n\n| Method | Purpose |\n| --- | --- |\n| Recall | Understand |\n\n[Source](https://example.com)\n\n[Unsafe](javascript:alert(1))\n\n<script>window.markdownExecuted=true</script>\n\n![Hidden](https://example.invalid/tracker.png)';
  await page.route('**/api/reading/answer', route => route.fulfill({ json: { answer } }));
  await page.route('**/api/reading/questions', route => route.fulfill({ json: { questions: [{ question: 'Practice question?', referenceAnswer: 'Practice answer.' }] } }));
  await page.goto('/zh-CN'); await expect(page.getByTestId('reading-file').first()).toBeEnabled();
  await page.getByTestId('reading-file').first().setInputFiles({ name: 'bubbles.txt', mimeType: 'text/plain', buffer: readingTxt(`Bubbles ${width} ${Date.now()}`) });
  await select(page); await page.getByRole('menuitem', { name: '提问', exact: true }).click();
  const question = 'How can I understand this?';
  await page.getByRole('textbox', { name: '输入你的问题', exact: true }).fill(question);
  await page.getByRole('button', { name: '生成答案', exact: true }).click();
  const rendered = page.getByTestId('reading-ai-answer'); await expect(rendered).toBeVisible();
  await expect(page.getByTestId('reading-user-question')).toHaveText(question);
  await expect(rendered.getByRole('heading', { name: 'Brief answer' })).toBeVisible();
  await expect(rendered.locator('strong')).toHaveText('Key point'); await expect(rendered.locator('em')).toHaveText('context');
  await expect(rendered.locator('ul li')).toHaveCount(2); await expect(rendered.locator('blockquote')).toContainText('Evidence');
  await expect(rendered.locator('pre code')).toContainText('const longLine'); await expect(rendered.locator('table')).toContainText('Recall');
  await expect(rendered.getByRole('link', { name: 'Source', exact: true })).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(rendered.getByRole('link', { name: 'Unsafe', exact: true })).not.toHaveAttribute('href', /^javascript:/i);
  await expect(rendered.locator('script,img')).toHaveCount(0);
  const layout = await page.getByTestId('reading-card').evaluate(card => {
    const q = card.querySelector('.manual-question-bubble')!, a = card.querySelector('.manual-answer-bubble')!;
    return { q: getComputedStyle(q).alignSelf, a: getComputedStyle(a).alignSelf, overflow: card.scrollWidth > card.clientWidth + 1 };
  });
  expect(layout).toEqual({ q: 'flex-end', a: 'flex-start', overflow: false });
  await expect(saveState(page)).toHaveAttribute('data-status', 'saved'); await page.reload();
  await expect(rendered.locator('table')).toContainText('Recall'); await expect(page.getByTestId('reading-user-question')).toHaveText(question);
  await select(page); await page.getByRole('menuitem', { name: '被提问', exact: true }).click();
  const quiz = page.getByTestId('reading-card').filter({ hasText: 'Practice question?' });
  await expect(quiz.locator('textarea')).toBeVisible(); await expect(quiz.locator('.manual-conversation')).toHaveCount(0);
});

for (const width of [1280, 390]) test(`practice bubbles keep source-only reference Markdown and submitted answers at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await page.route('**/api/reading/questions', route => route.fulfill({ json: { questions: [{ question: 'What does the selected passage say?', referenceAnswer: '**Only the source.**\n\n- Evidence\n\n> Selected text\n\n```txt\n' + 'x'.repeat(180) + '\n```\n\n| Point | Evidence |\n| --- | --- |\n| A | Source |\n\n<script>window.quizUnsafe=true</script>\n\n[Unsafe](javascript:alert(1))' }] } }));
  await page.goto('/zh-CN'); await expect(page.getByTestId('reading-file').first()).toBeEnabled();
  await page.getByTestId('reading-file').first().setInputFiles({ name: 'practice.txt', mimeType: 'text/plain', buffer: readingTxt(`Practice ${width} ${Date.now()}`) });
  await select(page); await page.getByRole('menuitem', { name: '被提问', exact: true }).click();
  const card = page.getByTestId('reading-card');
  await card.locator('textarea').fill('My own answer based on the passage.'); await card.getByRole('button', { name: '提交答案', exact: true }).click();
  await card.getByRole('button', { name: '查看答案', exact: true }).click();
  await expect(card.locator('.quiz-reference-bubble strong')).toHaveText('Only the source.');
  await expect(card.locator('.quiz-reference-bubble table')).toContainText('Source');
  await expect(card.locator('.quiz-reference-bubble script')).toHaveCount(0);
  await expect(card.getByRole('link', { name: 'Unsafe', exact: true })).not.toHaveAttribute('href', /^javascript:/i);
  const layout = await card.evaluate(root => ({ right: getComputedStyle(root.querySelector('.quiz-user-bubble')!).alignSelf, left: getComputedStyle(root.querySelector('.quiz-reference-bubble')!).alignSelf, overflow: root.scrollWidth > root.clientWidth + 1 }));
  expect(layout).toEqual({ right: 'flex-end', left: 'flex-start', overflow: false });
  await expect(saveState(page)).toHaveAttribute('data-status', 'saved'); await page.reload();
  await expect(card.locator('textarea')).toHaveValue('My own answer based on the passage.'); await expect(card.locator('textarea')).toBeDisabled();
  await expect(card.locator('.quiz-reference-bubble table')).toContainText('Source');
  await card.getByRole('button', { name: '隐藏答案', exact: true }).click(); await expect(card.locator('.quiz-reference-bubble')).toHaveCount(0);
});

for (const width of [1280, 390]) test(`practice answer input grows from one to five lines and restores height at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await page.route('**/api/reading/questions', route => route.fulfill({ json: { questions: [{ question: 'Explain the passage.', referenceAnswer: 'Use its evidence.' }] } }));
  await page.goto('/zh-CN'); await expect(page.getByTestId('reading-file').first()).toBeEnabled();
  await page.getByTestId('reading-file').first().setInputFiles({ name: 'autosize.txt', mimeType: 'text/plain', buffer: readingTxt(`Autosize ${width} ${Date.now()}`) });
  await select(page); await page.getByRole('menuitem', { name: '被提问', exact: true }).click();
  const input = page.locator('.quiz-user-bubble textarea');
  const size = () => input.evaluate(element => ({ height: element.clientHeight, scroll: element.scrollHeight, line: parseFloat(getComputedStyle(element).lineHeight) }));
  await expect(input).toBeVisible();
  expect((await size()).height).toBeLessThanOrEqual((await size()).line + 1);
  const fonts = await input.evaluate(element => ({ text: getComputedStyle(element).fontFamily, hint: getComputedStyle(element, '::placeholder').fontFamily, size: getComputedStyle(element, '::placeholder').fontSize }));
  expect(fonts.text).toBe(fonts.hint); expect(fonts.size).toBe('13px');
  await input.fill('First line\nSecond line'); await expect.poll(async () => (await size()).height).toBeGreaterThan((await size()).line * 1.9);
  await input.fill('A long answer wraps automatically without explicit newlines. '.repeat(20));
  await expect.poll(async () => (await size()).scroll > (await size()).height).toBe(true);
  expect((await size()).height).toBeLessThanOrEqual((await size()).line * 5 + 1);
  await input.fill('Short'); await expect.poll(async () => (await size()).height).toBeLessThanOrEqual((await size()).line + 1);
  await input.fill(Array.from({ length: 8 }, (_, i) => `Line ${i}`).join('\n'));
  await expect(saveState(page)).toHaveAttribute('data-status', 'saved'); await page.reload(); await expect(input).toHaveValue(/Line 7/);
  await expect.poll(async () => (await size()).scroll > (await size()).height).toBe(true);
  expect((await size()).height).toBeLessThanOrEqual((await size()).line * 5 + 1);
  await page.getByRole('button', { name: '提交答案', exact: true }).click(); await expect(input).toBeDisabled();
});
