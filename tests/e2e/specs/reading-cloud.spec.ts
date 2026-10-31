import { test, expect } from '@playwright/test';

test('cloud library hides reading results until the original is available', async ({ page }) => {
  await page.route('**/api/reading/books?summary=1', route => route.fulfill({ json: { books: [
    { id: 'a'.repeat(64), title: 'Results only.pdf', format: 'pdf', downloadable: false },
    { id: 'b'.repeat(64), title: 'Full sync.pdf', format: 'pdf', downloadable: true },
  ] } }));
  await page.goto('/en');
  await page.getByRole('button', { name: 'Cloud documents', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Cloud documents' });
  await expect(dialog.getByText('Results only.pdf')).toBeVisible();
  await expect(dialog.getByText('Import the original on this device to see reading results.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Download and open' })).toHaveCount(1);
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(dialog).toHaveCount(0);
});

test('cloud library explains the login requirement', async ({ page }) => {
  await page.route('**/api/reading/books?summary=1', route => route.fulfill({ status: 401, json: { code: 'login_required' } }));
  await page.goto('/en');
  await page.getByRole('button', { name: 'Cloud documents', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Sign in');
});
