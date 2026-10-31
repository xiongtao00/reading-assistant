import { test, expect } from '@playwright/test';
import { readingPdf } from '../fixtures/reading-pdf';

test('guest TXT import and restore never upload original bytes', async ({ page }) => {
  await page.route('**/api/auth/get-session', route => route.fulfill({ json: null }));
  const requests: string[] = [];
  page.on('request', request => { if (request.url().includes('/api/reading/')) requests.push(request.url()); });
  await page.goto('/en');
  await expect(page.getByRole('button', { name: 'Reading settings', exact: true })).toHaveCount(0);
  await page.getByTestId('reading-file').first().setInputFiles({ name: 'private.txt', mimeType: 'text/plain', buffer: Buffer.from('Private device passage for offline reading.') });
  await expect(page.getByRole('tab', { name: 'private.txt', exact: true })).toBeVisible();
  await expect(page.locator('.pdf-pane')).toContainText('Private device passage for offline reading.');
  await page.reload();
  await expect(page.getByRole('tab', { name: 'private.txt', exact: true })).toBeVisible();
  await expect(page.locator('.pdf-pane')).toContainText('Private device passage for offline reading.');
  expect(requests).toEqual([]);
});

test('guest PDF is parsed and rendered on device without the parse API', async ({ page }) => {
  await page.route('**/api/auth/get-session', route => route.fulfill({ json: null }));
  const requests: string[] = [];
  page.on('request', request => { if (request.url().includes('/api/reading/')) requests.push(request.url()); });
  await page.goto('/en');
  await page.getByTestId('reading-file').first().setInputFiles({ name: 'private.pdf', mimeType: 'application/pdf', buffer: readingPdf('Private device PDF', 1) });
  await expect(page.getByRole('tab', { name: 'private.pdf', exact: true })).toBeVisible();
  await expect(page.locator('.pdf-text-layer')).toContainText('Private device PDF');
  expect(requests).toEqual([]);
});
