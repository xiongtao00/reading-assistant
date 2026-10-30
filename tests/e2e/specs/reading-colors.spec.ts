import { test, expect } from '@playwright/test';
import { readingPdf } from '../fixtures/reading-pdf';
import { readingTxt } from '../fixtures/reading-text';
for (const pdf of [false, true]) test(`${pdf ? 'PDF' : 'text'}: question types share marker and highlight colors, green selection, and clickable answer links`, async ({ page }) => {
  await page.context().route('https://example.com/**', route => route.fulfill({ contentType: 'text/html', body: '<p>Linked source</p>' }));
  await page.route('**/api/reading/answer', route => route.fulfill({ json: { answer: '[Reference](https://example.com/reading)\n\nhttps://example.com/more' } }));
  await page.route('**/api/reading/questions', route => route.fulfill({ json: { questions: [{ question: 'Source question?', referenceAnswer: 'Source answer.' }] } }));
  await page.goto('/zh-CN'); await expect(page.getByTestId('reading-file').first()).toBeEnabled();
  const label = `Colors ${Date.now()}`;
  await page.getByTestId('reading-file').first().setInputFiles({ name: pdf ? 'colors.pdf' : 'colors.txt', mimeType: 'application/octet-stream', buffer: pdf ? readingPdf(label) : readingTxt(label) });
  const source = page.locator(pdf ? '.pdf-text-layer span' : '[data-paragraph="2"] p').first(); await expect(source).toBeVisible();
  const select = async (end: boolean) => source.evaluate((element, end) => {
    const node = element.firstChild!, length = node.textContent!.length, from = end ? length - 20 : 0;
    const range = document.createRange(); range.setStart(node, from); range.setEnd(node, from + 20);
    const selection = window.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
    element.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 400, clientY: 300 }));
  }, end);
  await select(false); await page.getByRole('menuitem', { name: '提问', exact: true }).click();
  const ask = page.locator('.manual-question-card'); await expect(ask.locator('.qa-card-header h2')).toHaveCount(0);
  await ask.locator('textarea').fill('Explain this idea.'); await ask.getByRole('button', { name: '生成答案', exact: true }).click();
  await expect(ask.getByRole('link', { name: 'https://example.com/more', exact: true })).toBeVisible();
  const popup = page.waitForEvent('popup'); await ask.getByRole('link', { name: 'Reference', exact: true }).click();
  const opened = await popup; await opened.waitForLoadState(); expect(opened.url()).toBe('https://example.com/reading'); await opened.close();
  await select(true); await page.getByRole('menuitem', { name: '被提问', exact: true }).click();
  const markers = page.locator(pdf ? '.pdf-card-marker' : '.text-reader-markers button');
  await expect(markers.filter({ hasText: 'Q' })).toHaveCount(2);

  for (const [mode, color, openColor] of [['ask', 'rgba(255, 225, 120, 0.16)', 'rgb(249, 228, 165)'], ['quiz', 'rgba(150, 195, 255, 0.16)', 'rgb(196, 221, 250)']]) {
    const badge = markers.locator(`:scope[data-mode="${mode}"]`);
    await expect(badge).toHaveAttribute('aria-expanded', 'true');
    expect(await badge.evaluate(element => getComputedStyle(element).backgroundColor)).toBe(openColor);
    expect(await source.evaluate((element, mode) => getComputedStyle(element, `::highlight(reading-${mode})`).backgroundColor, mode)).toBe(color);
    expect(await page.evaluate(mode => (CSS as any).highlights.get(`reading-${mode}`).size, mode)).toBe(1);
    await badge.click(); await expect(badge).toHaveAttribute('aria-expanded', 'false');
    expect(await badge.evaluate(element => ({ background: getComputedStyle(element).backgroundColor, border: getComputedStyle(element).borderStyle }))).toEqual({ background: 'rgba(0, 0, 0, 0)', border: 'dashed' });
    expect(await page.evaluate(mode => (CSS as any).highlights.get(`reading-${mode}`).size, mode)).toBe(1);
    await expect(page.getByTestId('reading-save-state')).toHaveAttribute('data-status', 'saved'); await page.reload();
    await expect(badge).toHaveAttribute('aria-expanded', 'false');
    await badge.click(); await expect(badge).toHaveAttribute('aria-expanded', 'true');
    expect(await badge.evaluate(element => getComputedStyle(element).backgroundColor)).toBe(openColor);
  }
  expect(await source.evaluate(element => getComputedStyle(element, '::selection').backgroundColor)).toBe('rgba(128, 195, 151, 0.2)');
  await page.locator('.quiz-question-card .card-actions button').last().click();
  expect(await source.evaluate(element => getComputedStyle(element, '::highlight(reading-focus)').backgroundColor)).toBe('rgba(128, 195, 151, 0.2)');
  await expect(page.getByTestId('reading-save-state')).toHaveAttribute('data-status', 'saved'); await page.reload();
  await expect(markers).toHaveCount(2);
  await expect.poll(() => page.evaluate(() => (CSS as any).highlights.get('reading-ask')?.size || 0)).toBe(1);
  await expect.poll(() => page.evaluate(() => (CSS as any).highlights.get('reading-quiz')?.size || 0)).toBe(1);
});
