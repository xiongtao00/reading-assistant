import { test, expect, type Page } from '@playwright/test';
import { readingEpub, readingMarkdown, readingTxt } from '../fixtures/reading-text';
import { readingIllustration } from '../fixtures/reading-images';
import { readingPdf } from '../fixtures/reading-pdf';
import type { ReadingDocument } from '../../../libs/reading/session';

type Upload = { name: string; mimeType: string; buffer: Buffer };
const status = (page: Page) => page.getByTestId('reading-save-state');
async function upload(page: Page, file: Upload) {
  await expect(page.getByTestId('reading-file').first()).toBeEnabled();
  const response = page.waitForResponse(value => value.url().endsWith('/api/reading/parse'));
  await page.getByTestId('reading-file').first().setInputFiles(file);
  const opened = await response; expect(opened.ok()).toBeTruthy();
  const document = (await opened.json()).document as ReadingDocument;
  await expect(status(page)).toHaveAttribute('data-document-id', document.id);
  await expect(page.getByTestId('reading-file').first()).toBeEnabled();
  return document;
}
async function saved(page: Page) {
  const id = await status(page).getAttribute('data-document-id');
  const response = await page.request.get(`/api/reading/documents/${id}`);
  expect(response.ok()).toBeTruthy();
  return (await response.json()).document as ReadingDocument;
}
async function selectParagraph(page: Page, paragraph = 2, keyboard = false) {
  const block = page.locator(`[data-paragraph="${paragraph}"]`);
  await block.scrollIntoViewIfNeeded();
  await block.evaluate((element, keyboard) => {
    const range = document.createRange(); range.selectNodeContents(element.querySelector('p') || element);
    const selection = window.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
    element.dispatchEvent(keyboard ? new KeyboardEvent('keyup', { key: 'Shift', bubbles: true }) : new MouseEvent('mouseup', { bubbles: true }));
  }, keyboard);
  await expect(page.getByTestId('reading-quiz-action')).toBeVisible();
}
async function scrollToParagraph(page: Page, paragraph: number) {
  await page.locator('.text-reader-scroll').evaluate((root, number) => {
    const block = root.querySelector(`[data-paragraph="${number}"]`)!;
    root.scrollTop += block.getBoundingClientRect().top - root.getBoundingClientRect().top - 24;
  }, paragraph);
}

test.beforeEach(async ({ page }) => {
  await page.route('https://example.invalid/tracker.png', route => route.fulfill({ contentType: 'image/svg+xml', body: readingIllustration }));
  await page.route('**/api/reading/questions', async route => {
    const { text } = route.request().postDataJSON();
    await route.fulfill({ json: { questions: [{ question: '这段原文如何帮助理解？', referenceAnswer: text }] } });
  });
});

for (const format of ['epub', 'markdown', 'txt'] as const) {
  test(`${format}: select, ask, answer, source markers, progress and refresh recovery`, async ({ page }) => {
    const title = `Reading ${format} ${Date.now()}`;
    const file: Upload = format === 'epub' ? { name: '阅读.epub', mimeType: 'application/epub+zip', buffer: readingEpub(title) }
      : format === 'markdown' ? { name: '笔记.md', mimeType: 'text/markdown', buffer: readingMarkdown(title) }
      : { name: '文本.txt', mimeType: 'text/plain', buffer: readingTxt(title) };
    await page.goto('/zh-CN');
    const document = await upload(page, file); expect(document.format).toBe(format);
    await expect(page.locator('.text-reader-scroll')).toBeVisible();
    await expect(page.locator('.pdf-canvas-viewer')).toHaveCount(0);
    await selectParagraph(page, 2, format === 'txt');
    const selected = await page.evaluate(() => window.getSelection()?.toString() || '');
    await page.getByRole('menuitem', { name: '被提问' }).click();
    const card = page.getByTestId('reading-card'); await expect(card).toHaveCount(1);
    await card.locator('textarea').fill(`${format} 的回答`);
    await card.getByRole('button', { name: '提交答案', exact: true }).click();
    await card.getByRole('button', { name: '查看答案', exact: true }).click();
    await expect(card.locator('.card-reference p')).toContainText(selected.slice(0, 15));
    await scrollToParagraph(page, 20);
    await expect.poll(async () => (await saved(page)).state.currentPage).toBe(20);
    await card.getByRole('button', { name: '原文第 2 段', exact: true }).click();
    await expect(page.locator('.text-reader-scroll')).toHaveAttribute('data-focus-highlights', '1');
    await expect.poll(() => page.evaluate(() => {
      const range = [...(CSS as any).highlights.get('reading-focus')][0] as Range;
      return range.getBoundingClientRect().top - document.querySelector('.text-reader-scroll')!.getBoundingClientRect().top;
    })).toBeCloseTo(24, 0);
    await card.getByRole('button', { name: '关闭问题卡片' }).click();
    await expect(card).toHaveCount(0);
    await page.locator('[data-paragraph="2"]').getByRole('button', { name: '打开问答卡片' }).click();
    await expect(card.locator('textarea')).toHaveValue(`${format} 的回答`);
    await page.locator('.text-reader-scroll').evaluate(root => root.dispatchEvent(new WheelEvent('wheel', { deltaY: -Math.log(1.2) / .002, ctrlKey: true, bubbles: true, cancelable: true })));
    await scrollToParagraph(page, 20);
    await expect.poll(async () => (await saved(page)).state.currentPage).toBe(20);
    await expect(status(page)).toHaveAttribute('data-status', 'saved');
    await page.reload();
    await expect(card.locator('textarea')).toHaveValue(`${format} 的回答`);
    await expect(card.locator('textarea')).toBeDisabled();
    await expect(card.getByRole('button', { name: '隐藏答案', exact: true })).toBeVisible();
    await expect.poll(() => page.locator('.text-reader-document').evaluate(node => Number(getComputedStyle(node).zoom))).toBeCloseTo(1.2, 2);
    await expect.poll(async () => (await saved(page)).state.currentPage).toBe(20);
    const recoveredTop = await page.locator('[data-paragraph="20"]').evaluate(block => block.getBoundingClientRect().top - block.closest('.text-reader-scroll')!.getBoundingClientRect().top);
    expect(recoveredTop).toBeCloseTo(24, 0);
    await page.getByRole('tab', { selected: true }).locator('..').getByRole('button').click();
    await expect(page.getByRole('tab')).toHaveCount(0);
    const reopened = await upload(page, { ...file, name: `renamed.${format === 'markdown' ? 'markdown' : format}` });
    expect(reopened.id).toBe(document.id);
    await expect(card.locator('textarea')).toHaveValue(`${format} 的回答`);
  });
}

test('EPUB follows spine order, keeps short paragraphs and navigates chapters without loading embedded resources', async ({ page }) => {
  const trackers: string[] = []; page.on('request', request => { if (request.url().includes('example.invalid')) trackers.push(request.url()); });
  await page.goto('/zh-CN');
  await upload(page, { name: 'book.EPUB', mimeType: 'application/epub+zip', buffer: readingEpub(`EPUB ${Date.now()}`) });
  const blocks = page.getByTestId('reading-paragraph');
  await expect(blocks.first()).toHaveText('第一章：阅读');
  await expect(blocks.nth(26)).toHaveText('短句。');
  await expect(blocks.nth(27)).toHaveText('第二章：复习');
  await expect(page.locator('.text-reader-document')).not.toContainText('EPUB 导航');
  await expect(page.locator('.text-reader-toolbar')).toHaveCount(0);
  await scrollToParagraph(page, 28);
  await expect.poll(async () => (await saved(page)).state.currentPage).toBe(28);
  expect(await page.evaluate(() => (window as Window & { __readingInjected?: boolean }).__readingInjected)).toBeUndefined();
  expect(trackers).toEqual([]);
});

test('Markdown renders structure safely, and .md / .markdown share a record', async ({ page }) => {
  const trackers: string[] = []; page.on('request', request => { if (request.url().includes('example.invalid')) trackers.push(request.url()); });
  await page.route('https://example.invalid/tracker.png', route => route.fulfill({ contentType: 'image/svg+xml', body: readingIllustration }));
  await page.goto('/zh-CN');
  const file = { name: 'notes.md', mimeType: 'text/markdown', buffer: readingMarkdown(`Markdown ${Date.now()}`) };
  const first = await upload(page, file);
  await expect(page.locator('.text-reader-document strong')).toHaveText('careful reader');
  await expect(page.locator('.text-reader-document ul li')).toHaveCount(2);
  await expect(page.locator('.text-reader-document blockquote')).toContainText('Read actively');
  await expect(page.locator('.text-reader-document code')).toContainText('const recall = true;');
  await expect(page.locator('.text-reader-document script')).toHaveCount(0);
  await expect(page.locator('.text-reader-document img')).toHaveCount(1);
  await expect.poll(() => page.locator('.text-reader-document img').evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  expect(await page.evaluate(() => (window as Window & { __readingInjected?: boolean }).__readingInjected)).toBeUndefined();
  const alias = await upload(page, { ...file, name: 'notes.markdown' });
  expect(alias.id).toBe(first.id); await expect(page.getByRole('tab')).toHaveCount(1);
  expect([...new Set(trackers)]).toEqual(['https://example.invalid/tracker.png']);
});

test('mixed PDF, EPUB, Markdown and TXT keep independent questions and restore all tabs', async ({ page }) => {
  await page.goto('/zh-CN');
  const suffix = String(Date.now());
  const files = [
    { name: 'paper.pdf', mimeType: 'application/pdf', buffer: readingPdf(`Mixed ${suffix}`) },
    { name: 'book.epub', mimeType: 'application/epub+zip', buffer: readingEpub(`Mixed ${suffix}`) },
    { name: 'notes.md', mimeType: 'text/markdown', buffer: readingMarkdown(`Mixed ${suffix}`) },
    { name: 'text.txt', mimeType: 'text/plain', buffer: readingTxt(`Mixed ${suffix}`) },
  ];
  await expect(page.getByTestId('reading-file').first()).toBeEnabled();
  await page.getByTestId('reading-file').first().setInputFiles(files);
  await expect(page.getByRole('tab')).toHaveCount(4);
  await expect(page.getByTestId('reading-file').first()).toBeEnabled();
  await selectParagraph(page); await page.getByRole('menuitem', { name: '被提问' }).click();
  await expect(page.getByTestId('reading-card')).toHaveCount(1);
  await page.getByTestId('reading-card').locator('textarea').fill('只属于 TXT 的回答');
  await page.getByRole('tab', { name: 'notes.md' }).click();
  await expect(page.getByTestId('reading-card')).toHaveCount(0);
  await expect(page.locator('.text-reader-document h1')).toContainText('Mixed');
  await page.getByRole('tab', { name: 'paper.pdf' }).click();
  await expect(page.locator('.pdf-text-layer span').first()).toBeAttached();
  await expect(page.locator('.text-reader-scroll')).toHaveCount(0);
  await page.getByRole('tab', { name: 'text.txt' }).click();
  await expect(page.getByTestId('reading-card').locator('textarea')).toHaveValue('只属于 TXT 的回答');
  await expect(status(page)).toHaveAttribute('data-status', 'saved');
  await page.reload();
  await expect(page.getByRole('tab')).toHaveCount(4);
  await expect(page.getByRole('tab', { name: 'text.txt', selected: true })).toBeVisible();
  await expect(page.getByTestId('reading-card').locator('textarea')).toHaveValue('只属于 TXT 的回答');
});

test('invalid imports explain the cause and preserve the open document', async ({ page }) => {
  await page.goto('/zh-CN');
  const original = await upload(page, { name: 'valid.txt', mimeType: 'text/plain', buffer: readingTxt(`Valid ${Date.now()}`) });
  for (const [name, buffer, message] of [
    ['unsupported.doc', Buffer.from('not supported'), '请选择 PDF、EPUB'],
    ['empty.txt', Buffer.from(' \n\n'), '没有可读取的文字'],
    ['broken.epub', Buffer.from('not a zip'), '文件已损坏'],
    ['encoding.txt', Buffer.from([0xc3, 0x28]), '编码'],
  ] as const) {
    await expect(page.getByTestId('reading-file').first()).toBeEnabled();
    await page.getByTestId('reading-file').first().setInputFiles({ name, mimeType: 'application/octet-stream', buffer });
    await expect(page.getByTestId('reading-load-panel').getByRole('alert')).toContainText(message);
    await expect(page.locator('.qa-pane').getByRole('alert')).toHaveCount(0);
    await expect(page.getByRole('tab')).toHaveCount(2);
    await page.getByRole('tab', { selected: true }).locator('..').locator('.reading-tab-close').click();
    await expect(page.getByRole('tab')).toHaveCount(1);
    await expect(status(page)).toHaveAttribute('data-document-id', original.id);
    await expect(page.locator('.text-reader-scroll')).toBeVisible();
  }
});

test('English UI supports UTF-16 TXT, literal markup and format-specific identity', async ({ page }) => {
  await page.goto('/en');
  const buffer = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('标题\n第二行\n\n<script>literal markup</script>\n\nRead this passage to discover how active recall improves understanding.', 'utf16le')]);
  const first = await upload(page, { name: 'unicode.TXT', mimeType: 'text/plain', buffer });
  await expect(page.getByTestId('reading-paragraph').first()).toHaveText('标题\n第二行');
  await expect(page.getByTestId('reading-paragraph').nth(1)).toHaveText('<script>literal markup</script>');
  await expect(page.locator('.text-reader-toolbar')).toHaveCount(0);
  const markdown = await upload(page, { name: 'unicode.md', mimeType: 'text/markdown', buffer });
  expect(markdown.id).not.toBe(first.id);
  await expect(page.getByRole('tab')).toHaveCount(2);
});
