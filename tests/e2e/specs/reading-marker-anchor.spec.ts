import { test, expect } from '@playwright/test';
import { readingDocx } from '../fixtures/reading-docx';
import { readingPdf } from '../fixtures/reading-pdf';
for (const pdf of [false, true]) test(`${pdf ? 'PDF' : 'text'} markers follow the selected text start through reflow, zoom and restore`, async ({ page }) => {
  await page.route('**/api/reading/questions', route => route.fulfill({ json: { questions: Array.from({ length: 3 }, (_, i) => ({ question: `Anchored question ${i}`, referenceAnswer: 'Selected evidence.' })) } }));
  await page.goto('/zh-CN'); await expect(page.getByTestId('reading-file').first()).toBeEnabled();
  await page.getByTestId('reading-file').first().setInputFiles({ name: pdf ? 'anchor.pdf' : 'anchor.txt', mimeType: 'application/octet-stream', buffer: pdf ? readingPdf(`Anchor ${Date.now()}`) : Buffer.from(`Anchor ${Date.now()}\n\n${'前面的文字与证据。'.repeat(25)}真正选中的文字从这里开始，需要标记准确跟随位置。\n\n${'Following paragraph.\n\n'.repeat(25)}`) });
  const source = page.locator(pdf ? '.pdf-text-layer span' : '[data-paragraph="2"] p').first(); await expect(source).toBeVisible();
  const original = await source.textContent();
  await source.evaluate((element, pdf) => {
    const node = element.firstChild!, start = pdf ? 30 : node.textContent!.indexOf('真正选中');
    const range = document.createRange(); range.setStart(node, start); range.setEnd(node, start + 20);
    const selection = window.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
    element.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 400, clientY: 300 }));
  }, pdf);
  await page.getByRole('menuitem', { name: '被提问', exact: true }).click();
  const markers = page.locator(pdf ? '.pdf-card-marker' : '.text-reader-markers button');
  await expect(markers).toHaveCount(3); await expect(markers.first()).toBeVisible();
  const placementError = () => markers.first().evaluate(button => {
    const range = [...(CSS as any).highlights.get('reading-quiz')][0] as Range | undefined;
    if (!range || getComputedStyle(button).visibility !== 'visible') return 999;
    const start = [...range.getClientRects()].find(rect => rect.width > 0 && rect.height > 0)!;
    const badge = button.getBoundingClientRect(), scale = badge.width / (button as HTMLElement).offsetWidth;
    return Math.max(Math.abs(badge.left - start.left), Math.abs(start.top - badge.bottom - 2 * scale));
  });
  await expect.poll(placementError).toBeLessThan(2);
  const overlap = await markers.evaluateAll(nodes => nodes.some((node, i) => nodes.slice(i + 1).some(other => { const a = node.getBoundingClientRect(), b = other.getBoundingClientRect(); return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top; })));
  expect(overlap).toBe(false); await expect(source).toHaveText(original!);
  await page.locator('.pdf-zoom-controls button').last().click(); await expect.poll(placementError).toBeLessThan(2);
  await page.setViewportSize({ width: 900, height: 900 }); await expect.poll(placementError).toBeLessThan(2);
  await expect(page.getByTestId('reading-save-state')).toHaveAttribute('data-status', 'saved'); await page.reload();
  await expect(markers).toHaveCount(3); await expect.poll(placementError).toBeLessThan(2);
  const card = page.getByTestId('reading-card').first(); await card.getByRole('button', { name: '关闭问题卡片', exact: true }).click();
  await markers.first().click(); await expect(page.getByTestId('reading-card')).toHaveCount(3); await expect(card).toBeVisible();
});


test('DOCX table markers anchor to the selected second-cell text and follow horizontal scrolling', async ({ page }) => {
  await page.route('**/api/reading/questions', route => route.fulfill({ json: { questions: [{ question: 'Table question', referenceAnswer: 'Evidence.' }] } }));
  await page.goto('/zh-CN'); await expect(page.getByTestId('reading-file').first()).toBeEnabled();
  await page.getByTestId('reading-file').first().setInputFiles({ name: 'table-anchor.docx', mimeType: 'application/octet-stream', buffer: readingDocx(`Table anchor ${Date.now()}`) });
  const cell = page.locator('table tr').nth(1).locator('td').last(); await cell.scrollIntoViewIfNeeded(); await page.waitForTimeout(150);
  await cell.evaluate(element => { const range = document.createRange(); range.setStart(element.firstChild!, 0); range.setEnd(element.firstChild!, 20); const selection = window.getSelection()!; selection.removeAllRanges(); selection.addRange(range); element.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 400, clientY: 300 })); });
  await page.getByRole('menuitem', { name: '被提问', exact: true }).click();
  const marker = page.locator('.text-reader-markers button'); await expect(marker).toBeVisible();
  const error = () => marker.evaluate(button => { const range = [...(CSS as any).highlights.get('reading-quiz')][0] as Range; return Math.abs(button.getBoundingClientRect().left - range.getClientRects()[0].left); });
  await expect.poll(error).toBeLessThan(2);
  await page.locator('.text-reader-table table').evaluate(table => { (table as HTMLElement).style.minWidth = '1200px'; });
  await expect.poll(error).toBeLessThan(2);
  await page.locator('.text-reader-table').evaluate(root => { root.scrollLeft = 150; }); await expect.poll(error).toBeLessThan(2);
  await marker.click(); await expect(page.getByTestId('reading-card')).toHaveCount(0);
});
