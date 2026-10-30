import { test, expect, type Page } from '@playwright/test';
import { unzipSync, zipSync, strToU8, strFromU8 } from 'fflate';
import { readingDocx } from '../fixtures/reading-docx';
import { readingTxt } from '../fixtures/reading-text';
const mimeType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const status = (page: Page) => page.getByTestId('reading-save-state');
async function upload(page: Page, buffer: Buffer, name = '阅读.DOCX') {
  await expect(page.getByTestId('reading-file').first()).toBeEnabled();
  const response = page.waitForResponse(response => response.url().endsWith('/api/reading/parse'));
  await page.getByTestId('reading-file').first().setInputFiles({ name, mimeType, buffer });
  const opened = await response; expect(opened.ok()).toBeTruthy(); const data = await opened.json();
  await expect(status(page)).toHaveAttribute('data-document-id', data.document.id);
  await expect(page.getByTestId('reading-file').first()).toBeEnabled(); return data;
}
async function saved(page: Page) {
  const id = await status(page).getAttribute('data-document-id');
  return (await (await page.request.get(`/api/reading/documents/${id}?snapshot=1`)).json());
}
async function scrollTo(page: Page, paragraph: number) {
  await page.locator('.text-reader-scroll').evaluate((root, paragraph) => {
    const block = root.querySelector(`[data-paragraph="${paragraph}"]`)!;
    root.scrollTop += block.getBoundingClientRect().top - root.getBoundingClientRect().top - 24;
  }, paragraph);
}
for (const paragraph of [2, 6]) {
  test(`DOCX ${paragraph === 2 ? 'body' : 'table'}: complete questions, answers, source, favorites, progress and recovery`, async ({ page }) => {
    await page.route('**/api/reading/questions', route => {
      const { text } = route.request().postDataJSON();
      return route.fulfill({ json: { questions: [{ question: '这段内容提供了哪些证据？', referenceAnswer: text }, { question: '如何用自己的话解释？', referenceAnswer: text }] } });
    });
    await page.goto('/zh-CN');
    const bytes = readingDocx(`DOCX ${paragraph} ${Date.now()}`);
    const imported = await upload(page, bytes);
    expect(imported.document.format).toBe('docx');
    expect(imported.snapshot.parser).toEqual({ id: 'reading-docx', version: '1' });
    expect(imported.snapshot.resources).toHaveLength(1);
    expect(imported.snapshot.content).not.toHaveProperty('assets');
    await expect(page.getByRole('heading', { name: '第一章：DOCX 阅读' })).toBeVisible();
    await expect(page.locator('table th')).toHaveAttribute('colspan', '2');
    await expect(page.locator('table td').first()).toHaveAttribute('rowspan', '2');
    await expect(page.locator('[data-paragraph="3"]')).toHaveText('• 列出证据');
    await expect(page.locator('[data-paragraph="4"]')).toContainText('第二行');
    await expect(page.locator('.text-reader-document img')).toHaveCount(2);
    for (const image of await page.locator('.text-reader-document img').all()) {
      await image.scrollIntoViewIfNeeded();
      await expect.poll(() => image.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    }
    const block = page.locator(`[data-paragraph="${paragraph}"]`);
    await block.scrollIntoViewIfNeeded();
    await page.waitForTimeout(150); // Let the pending scroll event settle before opening the selection menu.
    await block.evaluate(element => {
      const range = document.createRange(); range.selectNodeContents(element.querySelector('td:last-child') || element.querySelector('p') || element);
      const selection = window.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
      element.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
    await expect(page.getByTestId('reading-quiz-action')).toBeVisible();
    await page.getByRole('menuitem', { name: '被提问' }).click();
    const cards = page.getByTestId('reading-card'); await expect(cards).toHaveCount(2);
    await cards.nth(0).locator('textarea').fill('我的已提交回答');
    await cards.nth(0).getByRole('button', { name: '提交答案', exact: true }).click();
    await cards.nth(0).getByRole('button', { name: '查看答案', exact: true }).click();
    await expect(cards.nth(0).locator('.card-reference')).toBeVisible();
    await cards.nth(0).getByRole('button', { name: '取消收藏', exact: true }).click();
    await cards.nth(0).getByRole('button', { name: '收藏问题', exact: true }).click();
    await cards.nth(1).locator('textarea').fill('第二个问题的草稿');
    await cards.nth(0).getByRole('button', { name: '关闭问题卡片' }).click();
    await expect(cards).toHaveCount(1);
    await block.getByRole('button', { name: '打开问答卡片' }).first().click();
    await expect(cards).toHaveCount(2);
    await cards.nth(0).getByRole('button', { name: `原文第 ${paragraph} 段`, exact: true }).click();
    await expect(page.locator('.text-reader-scroll')).toHaveAttribute('data-focus-highlights', '1');
    await expect(page.locator('.text-reader-toolbar')).toHaveCount(0);
    await page.locator('.text-reader-scroll').evaluate(root => root.dispatchEvent(new WheelEvent('wheel', { deltaY: -Math.log(1.2) / .002, ctrlKey: true, bubbles: true, cancelable: true })));
    await expect.poll(() => page.locator('.text-reader-document').evaluate(node => Number(getComputedStyle(node).zoom))).toBeCloseTo(1.2, 2);
    await scrollTo(page, 20);
    await expect.poll(async () => (await saved(page)).document.state.currentPage).toBe(20);
    await expect(status(page)).toHaveAttribute('data-status', 'saved');
    const before = await saved(page);
    expect(before.document.state.cards[0].sourceReference).toEqual({ snapshotId: imported.snapshot.snapshotId, locator: { kind: 'block', blockId: `p-${paragraph}`, paragraph } });
    expect(before.document.state.cards[1].id).not.toBe(before.document.state.cards[0].id);
    await page.reload();
    await expect(cards.nth(0).locator('textarea')).toHaveValue('我的已提交回答');
    await expect(cards.nth(0).locator('textarea')).toBeDisabled();
    await expect(cards.nth(1).locator('textarea')).toHaveValue('第二个问题的草稿');
    await expect(cards.nth(0).locator('.card-reference')).toBeVisible();
    await expect.poll(() => page.locator('.text-reader-document').evaluate(node => Number(getComputedStyle(node).zoom))).toBeCloseTo(1.2, 2);
    expect((await saved(page)).snapshot).toEqual(imported.snapshot);
    await expect.poll(async () => (await saved(page)).document.state.currentPage).toBe(20);
    const image = page.locator('table img'); await image.scrollIntoViewIfNeeded();
    await expect.poll(() => image.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    await page.getByRole('button', { name: '关闭 阅读.DOCX', exact: true }).click();
    await expect(page.getByRole('tab')).toHaveCount(0);
    const renamed = await upload(page, bytes, 'renamed.docx');
    expect(renamed.document.id).toBe(imported.document.id); expect(renamed.snapshot).toEqual(imported.snapshot);
    await expect(cards.nth(0).locator('textarea')).toHaveValue('我的已提交回答');
  });
}

test('DOCX invalid/empty/oversized imports preserve existing content, and embedded links are never fetched', async ({ page }) => {
  await page.goto('/en');
  await expect(page.getByTestId('reading-file').first()).toHaveAttribute('accept', /\.docx/);
  const original = await upload(page, readingDocx(`Valid ${Date.now()}`));
  const large = readingDocx('large'); const view = new DataView(large.buffer, large.byteOffset, large.byteLength);
  for (let i = 0; i < large.length - 28; i++) if (view.getUint32(i, true) === 0x02014b50) { view.setUint32(i + 24, 101 * 1024 * 1024, true); break; }
  for (const [bytes, message] of [[Buffer.from('not a zip'), /damaged/], [readingDocx('empty', '<w:p/>'), /No readable text/], [large, /too much/]] as const) {
    await page.getByTestId('reading-file').first().setInputFiles({ name: 'broken.docx', mimeType, buffer: bytes });
    await expect(page.getByTestId('reading-load-panel').getByRole('alert')).toContainText(message);
    await expect(page.locator('.qa-pane').getByRole('alert')).toHaveCount(0);
    await expect(page.getByRole('tab')).toHaveCount(2);
    await page.getByRole('tab', { selected: true }).locator('..').locator('.reading-tab-close').click();
    await expect(status(page)).toHaveAttribute('data-document-id', original.document.id);
    await expect(page.getByRole('tab')).toHaveCount(1);
  }
  const files = unzipSync(readingDocx(`Linked ${Date.now()}`));
  files['word/_rels/document.xml.rels'] = strToU8(strFromU8(files['word/_rels/document.xml.rels']).replace('Target="media/diagram.png"', 'Target="https://docx-images.invalid/tracker.png" TargetMode="External"'));
  const requests: string[] = []; page.on('request', request => { if (request.url().includes('docx-images.invalid')) requests.push(request.url()); });
  await upload(page, Buffer.from(zipSync(files)), 'linked.docx');
  await expect(page.locator('.text-reader-document img')).toHaveCount(0);
  expect(requests).toEqual([]);
});

test('DOCX and existing TXT keep independent state after multi-file open and refresh', async ({ page }) => {
  await page.goto('/zh-CN');
  await expect(page.getByTestId('reading-file').first()).toBeEnabled();
  const opened = page.waitForResponse(response => response.url().endsWith('/api/reading/parse'));
  await page.getByTestId('reading-file').first().setInputFiles([
    { name: 'word.docx', mimeType, buffer: readingDocx(`Mixed ${Date.now()}`) },
    { name: 'existing.txt', mimeType: 'text/plain', buffer: readingTxt(`Other ${Date.now()}`) },
  ]);
  await opened; await expect(page.getByRole('tab')).toHaveCount(2);
  await expect(page.getByTestId('reading-file').first()).toBeEnabled();
  await expect(page.getByTestId('reading-load-panel')).toHaveCount(0);
  await page.getByRole('tab', { name: 'word.docx', exact: true }).click();
  await expect(page.locator('.text-reader-toolbar')).toHaveCount(0);
  await page.locator('.text-reader-scroll').evaluate(root => root.dispatchEvent(new WheelEvent('wheel', { deltaY: -Math.log(1.2) / .002, ctrlKey: true, bubbles: true, cancelable: true })));
  await expect(status(page)).toHaveAttribute('data-status', 'saved');
  await page.getByRole('tab', { name: 'existing.txt', exact: true }).click();
  await expect(page.locator('.text-reader-toolbar')).toHaveCount(0);
  await expect.poll(() => page.locator('.text-reader-document').evaluate(node => Number(getComputedStyle(node).zoom))).toBe(1);
  await page.reload(); await expect(page.getByRole('tab')).toHaveCount(2);
  await expect(page.getByRole('tab', { name: 'existing.txt', exact: true })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('tab', { name: 'word.docx', exact: true }).click();
  await expect.poll(() => page.locator('.text-reader-document').evaluate(node => Number(getComputedStyle(node).zoom))).toBeCloseTo(1.2, 2);
  await expect(page.locator('table img')).toHaveCount(1);
});
