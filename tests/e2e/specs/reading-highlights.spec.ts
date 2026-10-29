import { test, expect, type Page } from '@playwright/test';
import { readingPdf } from '../fixtures/reading-pdf';
import { readingTxt, readingMarkdown, readingEpub } from '../fixtures/reading-text';
import { readingDocx } from '../fixtures/reading-docx';
const saved = async (page: Page) => expect(page.getByTestId('reading-save-state')).toHaveAttribute('data-status', 'saved');
for (const format of ['pdf', 'txt', 'md', 'epub', 'docx', 'web'] as const) test(`${format}: exact question highlights persist until every associated question is unfavorited`, async ({ page }) => {
  const label = `Highlight ${format} ${Date.now()}`;
  const bytes = format === 'pdf' ? readingPdf(label) : format === 'txt' ? readingTxt(label) : format === 'md' ? readingMarkdown(label) : format === 'epub' ? readingEpub(label) : readingDocx(label);
  const file = { name: `highlight.${format}`, mimeType: 'application/octet-stream', buffer: bytes };
  await page.route('https://example.invalid/**', route => route.abort());
  await page.route('**/api/reading/questions', route => route.fulfill({ json: { questions: Array.from({ length: 3 }, (_, i) => ({ question: `Associated question ${i}`, referenceAnswer: 'Reference' })) } }));
  await page.goto('/zh-CN'); await expect(page.getByTestId('reading-file').first()).toBeEnabled();
  const open = async () => {
    if (format === 'web') {
      await page.getByRole('button', { name: '打开网页', exact: true }).click();
      await page.getByTestId('reading-url').fill(`https://article.reading.test/article?case=${encodeURIComponent(label)}`);
      await page.getByTestId('reading-url').press('Enter');
    } else await page.getByTestId('reading-file').first().setInputFiles(file);
  };
  await open();
  const selector = format === 'pdf' ? '.pdf-text-layer span' : '[data-paragraph="2"] p';
  const source = page.locator(selector).first(); await expect(source).toBeVisible();
  await source.evaluate(element => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT); let node = walker.nextNode()!;
    while (node.textContent!.length < 12 && walker.nextNode()) node = walker.currentNode;
    const range = document.createRange(); range.setStart(node, 1); range.setEnd(node, Math.min(node.textContent!.length, 10));
    const selection = window.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
    element.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  const selected = await page.evaluate(() => window.getSelection()!.toString());
  await expect(page.locator('.selected-quote')).toHaveCount(0);
  await page.getByTestId('reading-quiz-action').click(); await expect(page.getByTestId('reading-card')).toHaveCount(3); await saved(page);
  const host = page.locator(format === 'pdf' ? '.pdf-canvas-viewer' : '.text-reader-scroll');
  await expect(host).toHaveAttribute('data-question-highlights', '1');
  const highlighted = () => page.evaluate(() => [...(CSS as any).highlights.get('reading-question')].map((range: Range) => range.toString()));
  expect(await highlighted()).toEqual([selected]);
  const id = await page.getByTestId('reading-save-state').getAttribute('data-document-id');
  const response = await page.request.get(`/api/reading/documents/${id}`); const document = (await response.json()).document;
  expect(document.state.cards[0].sourceRanges[0].text).toBe(selected);
  for (let i = 0; i < 2; i++) { await page.getByTestId('reading-card').nth(i).getByRole('button', { name: '取消收藏', exact: true }).click(); await saved(page); }
  await page.getByTestId('reading-card').nth(2).getByRole('button', { name: '关闭问题卡片', exact: true }).click(); await saved(page);
  await expect(host).toHaveAttribute('data-question-highlights', '1');
  await page.reload(); await expect(host).toHaveAttribute('data-question-highlights', '1'); expect(await highlighted()).toEqual([selected]);
  await page.locator('.pdf-zoom-controls button').last().click(); await expect(host).toHaveAttribute('data-question-highlights', '1');
  if (format === 'pdf') {
    await host.evaluate(root => { root.scrollTop = root.scrollHeight; });
    await expect(host.locator('.pdf-page[data-page="1"] .pdf-text-layer')).toHaveCount(0);
    await host.evaluate(root => { root.scrollTop = 0; });
    await expect(host.locator('.pdf-page[data-page="1"] .pdf-text-layer')).toHaveCount(1);
    await expect(host).toHaveAttribute('data-question-highlights', '1'); expect(await highlighted()).toEqual([selected]);
  }
  await saved(page); await page.getByRole('tab', { selected: true }).locator('..').locator('.reading-tab-close').click();
  await expect(page.getByRole('tab')).toHaveCount(0); await open();
  await expect(host).toHaveAttribute('data-question-highlights', '1'); expect(await highlighted()).toEqual([selected]);
  await page.locator(format === 'pdf' ? '.pdf-card-marker' : '.text-reader-markers button').first().click();
  await expect(page.getByTestId('reading-card')).toHaveCount(3);
  await page.getByTestId('reading-card').nth(2).getByRole('button', { name: '取消收藏', exact: true }).click(); await saved(page);
  await expect(host).toHaveAttribute('data-question-highlights', '0');
  await page.reload(); await expect(host).toHaveAttribute('data-question-highlights', '0');
});

test('cross-paragraph selection highlights only its text and survives reload', async ({ page }) => {
  await page.route('**/api/reading/questions', route => route.fulfill({ json: { questions: [{ question: 'Cross paragraph question', referenceAnswer: 'Reference' }] } }));
  await page.goto('/zh-CN'); await expect(page.getByTestId('reading-file').first()).toBeEnabled();
  await page.getByTestId('reading-file').first().setInputFiles({ name: 'cross.txt', mimeType: 'text/plain', buffer: Buffer.from(`Cross ${Date.now()}\n\nRepeated passage. Repeated passage.\n\nNext paragraph has another selected passage.`) });
  await expect(page.locator('[data-paragraph="3"] p')).toBeVisible();
  await page.evaluate(() => {
    const first = document.querySelector('[data-paragraph="2"] p')!.firstChild!, last = document.querySelector('[data-paragraph="3"] p')!.firstChild!;
    const range = document.createRange(); range.setStart(first, 18); range.setEnd(last, 14);
    const selection = window.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
    last.parentElement!.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  await page.getByTestId('reading-quiz-action').click(); await saved(page);
  const host = page.locator('.text-reader-scroll'); await expect(host).toHaveAttribute('data-question-highlights', '2');
  const ranges = () => page.evaluate(() => [...(CSS as any).highlights.get('reading-question')].map((range: Range) => range.toString()));
  expect(await ranges()).toEqual(['Repeated passage.', 'Next paragraph']);
  await page.reload(); await expect(host).toHaveAttribute('data-question-highlights', '2'); expect(await ranges()).toEqual(['Repeated passage.', 'Next paragraph']);
});

for (const cross of [false, true]) test(`legacy cards without offsets recover their ${cross ? 'cross-paragraph' : 'single-paragraph'} source highlight`, async ({ page }) => {
  await page.goto('/zh-CN'); await expect(page.getByTestId('reading-file').first()).toBeEnabled();
  const text = `Legacy ${Date.now()}\n\nA careful reader keeps the evidence connected to the question.\n\nAdditional evidence supports the answer.`;
  const opened = page.waitForResponse(response => response.url().endsWith('/api/reading/parse'));
  await page.getByTestId('reading-file').first().setInputFiles({ name: 'legacy.txt', mimeType: 'text/plain', buffer: Buffer.from(text) });
  const document = (await (await opened).json()).document;
  const card = { id: crypto.randomUUID(), createdAt: new Date().toISOString(), question: 'Legacy question', referenceAnswer: 'Reference', sourceText: cross ? 'question. Additional evidence' : 'careful reader', page: 2, top: 0, answer: '', submitted: false, showReference: false, favorite: true, closed: true };
  await saved(page);
  const current = (await (await page.request.get(`/api/reading/documents/${document.id}`)).json()).document;
  const updated = await page.request.put(`/api/reading/documents/${document.id}`, { headers: { Origin: new URL(page.url()).origin }, data: { revision: current.revision, state: { ...current.state, cards: [card] } } }); expect(updated.ok()).toBe(true);
  await page.reload(); await expect(page.locator('.text-reader-scroll')).toHaveAttribute('data-question-highlights', cross ? '2' : '1');
  expect(await page.evaluate(() => [...(CSS as any).highlights.get('reading-question')].map((range: Range) => range.toString()))).toEqual(cross ? ['question.', 'Additional evidence'] : ['careful reader']);
});
