import { test, expect } from '@playwright/test';
import { readingPdf } from '../fixtures/reading-pdf';

for (const format of ['txt', 'pdf'] as const) for (const mode of ['ask', 'quiz'] as const) test(`${format} ${mode}: locate every precise source range without requiring favorites`, async ({ page }) => {
  await page.route('**/api/reading/questions', route => route.fulfill({ json: { questions: [{ question: 'Source question?', referenceAnswer: 'Reference.' }] } }));
  await page.goto('/zh-CN'); await expect(page.getByTestId('reading-file').first()).toBeEnabled();
  await page.getByTestId('reading-file').first().setInputFiles({ name: `locate.${format}`, mimeType: 'application/octet-stream', buffer: format === 'pdf' ? readingPdf(`Locate ${Date.now()}`, 2) : Buffer.from(`Locate ${Date.now()}\n\nRepeated passage. Repeated passage.\n\nNext paragraph contains the evidence.\n\n${'More text.\n\n'.repeat(30)}`) });
  const first = format === 'pdf' ? '.pdf-page[data-page="1"] .pdf-text-layer span' : '[data-paragraph="2"] p';
  const last = format === 'pdf' ? '.pdf-page[data-page="2"] .pdf-text-layer span' : '[data-paragraph="3"] p';
  await expect(page.locator(first).first()).toBeAttached(); await expect(page.locator(last).first()).toBeAttached();
  await page.evaluate(({ first, last, pdf }) => {
    const a = document.querySelector(first)!, b = document.querySelector(last)!;
    const range = document.createRange(); range.setStart(a.firstChild!, pdf ? 5 : 18); range.setEnd(b.firstChild!, 14);
    const selection = window.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
    b.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 400, clientY: 300 }));
  }, { first, last, pdf: format === 'pdf' });
  await page.getByRole('menuitem', { name: mode === 'ask' ? '提问' : '被提问', exact: true }).click();
  const card = page.getByTestId('reading-card'); await expect(card).toHaveCount(1);
  if (mode === 'quiz') {
    await expect(card.locator('h2')).toHaveText('问题：Source question?');
    await expect(card.locator('.card-actions button')).toHaveCount(4);
    await card.getByRole('button', { name: '取消收藏', exact: true }).click();
    await card.getByRole('button', { name: '查看答案', exact: true }).click();
    await expect(card.locator('.card-reference button')).toHaveCount(0);
  } else await expect(card.getByRole('button', { name: '收藏问题', exact: true })).toBeVisible();
  await expect(page.getByTestId('reading-save-state')).toHaveAttribute('data-status', 'saved');
  const id = await page.getByTestId('reading-save-state').getAttribute('data-document-id');
  const document = (await (await page.request.get(`/api/reading/documents/${id}`)).json()).document;
  const expected = document.state.cards[0].sourceRanges.map((source: { text: string }) => source.text);
  expect(expected).toHaveLength(2);
  const host = page.locator(format === 'pdf' ? '.pdf-canvas-viewer' : '.text-reader-scroll');
  await card.locator('.card-actions button').last().click();
  await expect(host).toHaveAttribute('data-focus-highlights', '2');
  const highlighted = () => page.evaluate(() => [...(CSS as any).highlights.get('reading-focus')].map((range: Range) => range.toString()));
  expect(await highlighted()).toEqual(expected);
  await host.evaluate(root => { root.scrollTop = root.scrollHeight; });
  await card.locator('.card-actions button').last().click();
  await expect.poll(async () => (await highlighted()).length).toBe(2);
  expect(await highlighted()).toEqual(expected);
});
