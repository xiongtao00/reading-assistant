import { test, expect } from '@playwright/test';
import { readingEpub, readingMarkdown, readingTxt } from '../fixtures/reading-text';
import { readingDocx } from '../fixtures/reading-docx';
import { readingPdf } from '../fixtures/reading-pdf';

for (const format of ['epub', 'md', 'txt', 'docx'] as const) {
  test(`${format}: floating zoom, optional contents, and restored scale`, async ({ page }) => {
    await page.goto('/zh-CN'); await expect(page.getByTestId('reading-file').first()).toBeEnabled();
    const title = `Navigation ${Date.now()}`;
    const buffer = format === 'epub' ? readingEpub(title) : format === 'md' ? readingMarkdown(title) : format === 'docx' ? readingDocx(title) : readingTxt(title);
    await page.getByTestId('reading-file').first().setInputFiles({ name: `book.${format}`, mimeType: 'application/octet-stream', buffer });
    const controls = page.getByRole('group', { name: '缩放', exact: true });
    await expect(controls).toBeVisible(); await expect(controls.locator('span')).toHaveText('100%');
    await expect(page.locator('.text-reader-toolbar')).toHaveCount(0);
    const before = await page.locator('.text-reader-scroll').boundingBox();
    await page.getByRole('button', { name: '放大文字', exact: true }).click();
    await expect(controls.locator('span')).toHaveText('120%');
    expect(await page.locator('.text-reader-scroll').boundingBox()).toEqual(before);
    const toggle = page.getByRole('button', { name: '目录', exact: true });
    if (format === 'txt') await expect(toggle).toHaveCount(0);
    else {
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(page.getByRole('navigation', { name: '目录', exact: true })).toHaveCount(0);
      await toggle.click();
      const nav = page.getByRole('navigation', { name: '目录', exact: true }); await expect(nav).toBeVisible();
      const target = format === 'epub' ? '第二章：复习' : format === 'docx' ? '第一章：DOCX 阅读' : 'Section 20';
      if (format === 'md') {
        await nav.getByRole('button', { name: `收起 ${title}`, exact: true }).click();
        await expect(nav.getByRole('button', { name: target, exact: true })).toHaveCount(0);
        await nav.getByRole('button', { name: `展开 ${title}`, exact: true }).click();
      }
      await nav.getByRole('button', { name: target, exact: true }).click();
      await expect(nav.getByRole('button', { name: target, exact: true })).toHaveAttribute('aria-current', 'location');
      const block = page.locator('.text-reader-document [data-paragraph]').filter({ hasText: target }).first();
      expect(await block.evaluate(element => element.getBoundingClientRect().top - element.closest('.text-reader-scroll')!.getBoundingClientRect().top)).toBeCloseTo(24, 0);
      await nav.press('Escape'); await expect(toggle).toBeFocused(); await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    }
    await expect(page.getByTestId('reading-save-state')).toHaveAttribute('data-status', 'saved');
    await page.reload(); await expect(page.getByRole('group', { name: '缩放', exact: true }).locator('span')).toHaveText('120%');
  });
}

test('PDF bookmarks navigate pages and nested entries collapse', async ({ page }) => {
  await page.goto('/zh-CN'); await expect(page.getByTestId('reading-file').first()).toBeEnabled();
  await page.getByTestId('reading-file').first().setInputFiles({ name: 'outline.pdf', mimeType: 'application/pdf', buffer: readingPdf(`Bookmarks ${Date.now()}`, 3, true) });
  const toggle = page.getByRole('button', { name: '目录', exact: true }); await expect(toggle).toBeVisible(); await toggle.click();
  const nav = page.getByRole('navigation', { name: '目录', exact: true });
  await expect(nav.getByRole('button', { name: 'Details', exact: true })).toBeVisible();
  await nav.getByRole('button', { name: '收起 Chapter One', exact: true }).click(); await expect(nav.getByRole('button', { name: 'Details', exact: true })).toHaveCount(0);
  await nav.getByRole('button', { name: '展开 Chapter One', exact: true }).click();
  await nav.getByRole('button', { name: 'Chapter Three', exact: true }).click();
  await expect(page.locator('.page-indicator')).toContainText('第 3 页');
  const offset = await page.locator('.pdf-page[data-page="3"]').evaluate(element => element.getBoundingClientRect().top - element.closest('.pdf-canvas-viewer')!.getBoundingClientRect().top);
  expect(offset).toBeCloseTo(12, 0);
});

test('tabs meet the reading surface, retain keyboard navigation, and work on narrow screens', async ({ page }) => {
  await page.goto('/zh-CN'); await expect(page.getByTestId('reading-file').first()).toBeEnabled();
  await page.getByTestId('reading-file').first().setInputFiles([
    { name: '测试.pdf', mimeType: 'application/pdf', buffer: readingPdf('Chrome tabs') },
    { name: 'Happy-LLM-chapter-long-name.md', mimeType: 'text/markdown', buffer: readingMarkdown('Tab contents') },
    { name: '草房子.epub', mimeType: 'application/epub+zip', buffer: readingEpub() },
  ]);
  await expect(page.getByRole('tab')).toHaveCount(3);
  const bottomGap = () => page.locator('.reading-tab.is-active').evaluate(tab => document.querySelector('.reader-columns')!.getBoundingClientRect().top - tab.getBoundingClientRect().bottom);
  expect(Math.abs(await bottomGap())).toBeLessThanOrEqual(1);
  await page.getByRole('tab', { name: '测试.pdf', exact: true }).click();
  await expect(page.locator('.pdf-page')).toHaveCount(3); await expect(page.getByRole('button', { name: '目录', exact: true })).toHaveCount(0);
  await page.getByRole('tab', { selected: true }).press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Happy-LLM-chapter-long-name.md', exact: true })).toHaveAttribute('aria-selected', 'true');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  expect(Math.abs(await bottomGap())).toBeLessThanOrEqual(1);
  await page.getByRole('button', { name: '目录', exact: true }).click();
  const nav = page.getByRole('navigation', { name: '目录', exact: true });
  await nav.getByRole('button', { name: 'Section 5', exact: true }).click(); await expect(nav).toHaveCount(0);
  await page.getByRole('button', { name: '关闭 Happy-LLM-chapter-long-name.md', exact: true }).click(); await expect(page.getByRole('tab')).toHaveCount(2);
});
