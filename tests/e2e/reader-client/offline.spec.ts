import { expect, test } from '@playwright/test';
import { readingPdf } from '../fixtures/reading-pdf';

test('bundled reader starts offline and restores original text and PDF without a backend', async ({ page, context }) => {
  const apiRequests: string[] = [];
  page.on('request', request => { if (request.url().includes('/api/')) apiRequests.push(request.url()); });
  await page.goto('/');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await page.getByTestId('reading-file').first().setInputFiles([
    { name: 'offline.txt', mimeType: 'text/plain', buffer: Buffer.from('A bundled reader can restore this private passage offline.') },
    { name: 'offline.pdf', mimeType: 'application/pdf', buffer: readingPdf('A private offline PDF', 1) },
  ]);
  await expect(page.locator('.pdf-text-layer')).toContainText('A private offline PDF');
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('tab', { name: 'offline.pdf', exact: true })).toBeVisible();
  await expect(page.locator('.pdf-text-layer')).toContainText('A private offline PDF');
  await page.getByRole('tab', { name: 'offline.txt', exact: true }).click();
  await expect(page.locator('.pdf-pane')).toContainText('restore this private passage offline');
  expect(apiRequests).toEqual([]);
});

test('reader shortcuts zoom the document and leave input editing untouched', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('reading-file').first().setInputFiles({ name: 'shortcuts.txt', mimeType: 'text/plain', buffer: Buffer.from('Keyboard commands control this reading surface.') });
  await expect(page.getByTestId('reading-paragraph').first()).toBeVisible();
  const document = page.locator('.text-reader-document');
  const before = await document.evaluate(element => getComputedStyle(element).zoom);
  await page.keyboard.press('ControlOrMeta+=');
  await expect.poll(() => document.evaluate(element => getComputedStyle(element).zoom)).not.toBe(before);
  await page.keyboard.press('ControlOrMeta+0');
  await expect.poll(() => document.evaluate(element => getComputedStyle(element).zoom)).toBe(before);
  await page.keyboard.press('ControlOrMeta+Shift+O');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const address = dialog.getByRole('textbox');
  await address.fill('https://example.com/article');
  await address.press('ControlOrMeta+a');
  await expect(address).toHaveValue('https://example.com/article');
});

test('closing a local document clears its device workspace entry across reload', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('reading-file').first().setInputFiles({ name: 'close.txt', mimeType: 'text/plain', buffer: Buffer.from('A locally opened document may be closed.') });
  await expect(page.getByTestId('reading-paragraph').first()).toBeVisible();
  await page.getByRole('button', { name: 'Close close.txt', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'close.txt', exact: true })).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('reading-file').first()).toBeEnabled();
  await expect(page.getByRole('tab', { name: 'close.txt', exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('reading-workspace-v2:guest'))).toBeNull();
});
