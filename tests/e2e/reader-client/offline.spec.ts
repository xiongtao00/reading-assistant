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
