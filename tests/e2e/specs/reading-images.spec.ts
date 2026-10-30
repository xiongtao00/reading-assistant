import { test, expect, type Page } from '@playwright/test';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { readingImageEpub, readingImageMarkdown, readingIllustration, inlinePng } from '../fixtures/reading-images';
import type { ReadingDocument } from '../../../libs/reading/session';

type Upload = { name: string; mimeType: string; buffer: Buffer };
const saveStatus = (page: Page) => page.getByTestId('reading-save-state');
async function open(page: Page, file: Upload) {
  await expect(page.getByTestId('reading-file').first()).toBeEnabled();
  const ready = page.waitForResponse(response => response.url().endsWith('/api/reading/parse'));
  await page.getByTestId('reading-file').first().setInputFiles(file);
  const response = await ready; expect(response.ok()).toBeTruthy();
  const document = (await response.json()).document as ReadingDocument;
  await expect(saveStatus(page)).toHaveAttribute('data-document-id', document.id);
  await expect(page.getByTestId('reading-file').first()).toBeEnabled();
  await expect(page.locator('.text-reader-scroll')).toBeVisible();
  return document;
}
async function serverDocument(page: Page) {
  const id = await saveStatus(page).getAttribute('data-document-id');
  return (await (await page.request.get(`/api/reading/documents/${id}`)).json()).document as ReadingDocument;
}
async function loaded(page: Page, selector: string) {
  await expect.poll(() => page.locator(selector).first().evaluate(img => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0)).toBe(true);
}
async function select(page: Page, paragraph: number) {
  const node = page.locator(`[data-paragraph="${paragraph}"]`); await node.scrollIntoViewIfNeeded();
  await node.evaluate(block => {
    const range = document.createRange(); range.selectNodeContents(block.querySelector('p') || block);
    const selection = window.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
    block.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  await page.getByRole('menuitem', { name: '被提问' }).click();
  await expect(page.getByTestId('reading-card')).toHaveCount(1);
}
let folder: string, emptyFolder: string;
const markdown = readingImageMarkdown('Local folder illustration', 'images/diagram.svg');
test.beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), 'reading-image-folder-'));
  mkdirSync(join(folder, 'images')); writeFileSync(join(folder, 'notes.md'), markdown); writeFileSync(join(folder, 'images/diagram.svg'), readingIllustration);
  emptyFolder = join(folder, 'no-markdown'); mkdirSync(emptyFolder); writeFileSync(join(emptyFolder, 'image.svg'), readingIllustration);
});
test.afterAll(() => { if (folder) rmSync(folder, { recursive: true, force: true }); });
test.beforeEach(async ({ page }) => {
  await page.route('**/api/reading/questions', route => route.fulfill({ json: { questions: [{ question: '如何通过这段原文检验理解？', referenceAnswer: '主动回忆并用自己的话说明。' }] } }));
});

test('GB18030 / GBK TXT imports correct Chinese and supplementary characters and survives refresh', async ({ page }) => {
  await page.goto('/zh-CN');
  const file = { name: '细说汉字.txt', mimeType: 'text/plain', buffer: Buffer.concat([Buffer.from('cfb8cbb5babad7d6a3bad6d0cec4d4c4b6c1a1a395328236', 'hex'), Buffer.from('\n\nEncoding test ' + Date.now())]) };
  const document = await open(page, file);
  await expect(page.getByTestId('reading-paragraph').first()).toHaveText('细说汉字：中文阅读。𠀀');
  await page.reload();
  await expect(page.getByTestId('reading-paragraph').first()).toHaveText('细说汉字：中文阅读。𠀀');
  await expect(saveStatus(page)).toHaveAttribute('data-document-id', document.id);
});

test('EPUB loads embedded and SVG-wrapped images, preserves paragraph citations and releases asset URLs', async ({ page }) => {
  await page.addInitScript(() => {
    const state = window as Window & { revokedReadingImages?: string[] }; state.revokedReadingImages = [];
    const revoke = URL.revokeObjectURL.bind(URL); URL.revokeObjectURL = url => { state.revokedReadingImages!.push(url); revoke(url); };
  });
  const external: string[] = []; page.on('request', request => { if (request.url().includes('example.invalid')) external.push(request.url()); });
  await page.goto('/zh-CN');
  await open(page, { name: 'illustrated.epub', mimeType: 'application/epub+zip', buffer: readingImageEpub(`Images ${Date.now()}`) });
  await loaded(page, '.text-reader-document img:first-of-type');
  const first = page.locator('.text-reader-document img').first(); const originalUrl = await first.getAttribute('src');
  expect(originalUrl).toMatch(/^blob:/);
  await expect(page.getByTestId('reading-paragraph').nth(1)).toContainText('第 1 段。');
  await select(page, 2);
  await page.getByTestId('reading-card').getByRole('button', { name: '查看答案', exact: true }).click();
  await expect(page.getByRole('button', { name: '原文第 2 段' })).toBeVisible();
  await page.getByRole('button', { name: '原文第 2 段' }).click();
  await expect(page.locator('.text-reader-scroll')).toHaveAttribute('data-focus-highlights', '1');
  expect((await serverDocument(page)).state.cards[0].page).toBe(2);
  await page.locator('img[alt="书内插图"]').scrollIntoViewIfNeeded(); await loaded(page, 'img[alt="书内插图"]');
  await expect(page.locator('.reading-image-fallback')).toContainText('图片无法加载');
  await open(page, { name: 'other.txt', mimeType: 'text/plain', buffer: Buffer.from('Another reading document ' + Date.now()) });
  await expect.poll(() => page.evaluate(url => (window as Window & { revokedReadingImages?: string[] }).revokedReadingImages?.includes(url!), originalUrl)).toBe(true);
  await page.getByRole('tab', { name: 'illustrated.epub' }).click();
  await page.locator('.text-reader-scroll').evaluate(root => { root.scrollTop = 0; });
  await loaded(page, '.text-reader-document img:first-of-type');
  expect(await page.locator('.text-reader-document img').first().getAttribute('src')).not.toBe(originalUrl);
  expect(external).toEqual([]);
});

test('Markdown loads web, inline and reference images and handles failed or unsafe sources', async ({ page }) => {
  await page.route('https://reading-images.invalid/diagram.svg', route => route.fulfill({ contentType: 'image/svg+xml', body: readingIllustration }));
  await page.route('https://reading-images.invalid/missing.png', route => route.fulfill({ status: 404, body: 'missing' }));
  await page.goto('/zh-CN');
  await open(page, { name: 'pictures.md', mimeType: 'text/markdown', buffer: Buffer.from(`# Image test ${Date.now()}\n\n![Web](https://reading-images.invalid/diagram.svg)\n\n![Inline](${inlinePng})\n\n![Reference][picture]\n\n![Broken](https://reading-images.invalid/missing.png)\n\n![Blocked](javascript:alert%281%29)\n\n<img src="bad" onerror="window.__readingInjected=true">\n\n[picture]: https://reading-images.invalid/diagram.svg`) });
  for (const alt of ['Web', 'Inline', 'Reference']) { await page.locator(`img[alt="${alt}"]`).scrollIntoViewIfNeeded(); await loaded(page, `img[alt="${alt}"]`); }
  await expect(page.locator('.reading-image-fallback')).toHaveCount(2);
  await expect(page.locator('img[alt="Web"]')).toHaveAttribute('referrerpolicy', 'no-referrer');
  await expect(page.locator('.text-reader-document img[src^="javascript:"], .text-reader-document script')).toHaveCount(0);
  expect(await page.evaluate(() => (window as Window & { __readingInjected?: boolean }).__readingInjected)).toBeUndefined();
});

for (const result of ['loaded', 'failed'] as const) {
test(`late image ${result} preserves the viewport passage and restored reading position`, async ({ page }) => {
  let release!: () => void; let requested = false; let firstRequest = true;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('https://reading-images.invalid/diagram.svg', async route => {
    if (firstRequest) { firstRequest = false; requested = true; await gate; }
    await route.fulfill(result === 'loaded' ? { contentType: 'image/svg+xml', headers: { 'Cache-Control': 'no-store' }, body: readingIllustration } : { status: 404, body: 'missing' });
  });
  await page.goto('/zh-CN');
  await open(page, { name: 'late.md', mimeType: 'text/markdown', buffer: readingImageMarkdown(`Late ${Date.now()}`) });
  await expect.poll(() => requested).toBe(true);
  await page.locator('.text-reader-scroll').evaluate(root => {
    const block = root.querySelector('[data-paragraph="20"]')!;
    root.scrollTop += block.getBoundingClientRect().top - root.getBoundingClientRect().top - 24;
  });
  await expect.poll(async () => (await serverDocument(page)).state.currentPage).toBe(20);
  const top = () => page.locator('[data-paragraph="20"]').evaluate(block => block.getBoundingClientRect().top - block.closest('.text-reader-scroll')!.getBoundingClientRect().top);
  const before = await top(); release();
  if (result === 'loaded') await loaded(page, 'img[alt="Network illustration"]');
  else await expect(page.locator('.reading-image-fallback')).toContainText('图片无法加载');
  await expect.poll(async () => Math.abs(await top() - before)).toBeLessThan(2);
  await expect.poll(async () => (await serverDocument(page)).state.currentPage).toBe(20);
  await expect(saveStatus(page)).toHaveAttribute('data-status', 'saved');
  await page.reload(); await expect(page.locator('[data-paragraph="20"]')).toBeVisible();
  await expect.poll(async () => Math.abs(await top() - 24)).toBeLessThan(2);
});

}

test('Markdown folder import adds local images to an open document, keeps answers and restores cached resources', async ({ page }) => {
  const bodies: Buffer[] = []; page.on('request', request => { if (request.url().endsWith('/api/reading/parse')) bodies.push(request.postDataBuffer()!); });
  await page.goto('/zh-CN'); const document = await open(page, { name: 'notes.md', mimeType: 'text/markdown', buffer: markdown });
  await expect(page.locator('.reading-image-fallback')).toContainText('本地图片请通过');
  await select(page, 3); await page.getByTestId('reading-card').locator('textarea').fill('本地图片的问答草稿');
  await expect(page.getByTestId('reading-folder').first()).toBeEnabled();
  await page.getByTestId('reading-folder').first().setInputFiles(folder);
  await expect(page.getByTestId('reading-file').first()).toBeEnabled(); await expect(page.getByRole('tab')).toHaveCount(1);
  await page.locator('img[alt="Network illustration"]').scrollIntoViewIfNeeded(); await loaded(page, 'img[alt="Network illustration"]');
  await expect(page.locator('img[alt="Network illustration"]')).toHaveAttribute('src', /^blob:/);
  await expect(page.getByTestId('reading-card').locator('textarea')).toHaveValue('本地图片的问答草稿');
  await expect(saveStatus(page)).toHaveAttribute('data-document-id', document.id);
  await expect(saveStatus(page)).toHaveAttribute('data-status', 'saved');
  await page.reload();
  await page.locator('img[alt="Network illustration"]').scrollIntoViewIfNeeded(); await loaded(page, 'img[alt="Network illustration"]');
  await expect(page.getByTestId('reading-card').locator('textarea')).toHaveValue('本地图片的问答草稿');
  expect(bodies.every(body => body.equals(markdown))).toBe(true);
});

test('folder without Markdown explains the problem and preserves the active file', async ({ page }) => {
  await page.goto('/en'); const document = await open(page, { name: 'keep.txt', mimeType: 'text/plain', buffer: Buffer.from('Keep this reading document ' + Date.now()) });
  await page.getByTestId('reading-folder').first().setInputFiles(emptyFolder);
  await expect(page.locator('.pdf-pane').getByRole('alert')).toHaveText('No Markdown files were found in this folder.');
  await expect(page.getByRole('tab')).toHaveCount(1); await expect(saveStatus(page)).toHaveAttribute('data-document-id', document.id);
});
