import { test, expect } from '@playwright/test';

test('cloud trash requires confirmation and restores a deleted cloud entry', async ({ page }) => {
  const id = 'c'.repeat(64);
  let deleted = false, deletes = 0, restores = 0;
  await page.route('**/api/reading/books?summary=1', route => route.fulfill({ json: { books: deleted ? [] : [{ id, title: 'Keep local.txt', format: 'txt', downloadable: false }] } }));
  await page.route('**/api/reading/books?trash=1', route => route.fulfill({ json: { books: deleted ? [{ id, title: 'Keep local.txt', format: 'txt', purgeAt: '2026-11-30T00:00:00Z' }] : [] } }));
  await page.route(`**/api/reading/documents/${id}/trash`, route => {
    if (route.request().method() === 'DELETE') { deletes++; deleted = true; }
    else { restores++; deleted = false; }
    return route.fulfill({ json: { status: deleted ? 'trashed' : 'restored' } });
  });
  await page.goto('/en');
  await page.getByRole('button', { name: 'Cloud documents', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Cloud documents' });
  await dialog.getByRole('button', { name: 'Delete cloud data', exact: true }).click();
  expect(deletes).toBe(0);
  await expect(dialog.getByText('Remove cloud access', { exact: false })).toBeVisible();
  await dialog.getByRole('button', { name: 'Move to cloud trash', exact: true }).click();
  await expect(dialog.getByText('No synced documents yet.')).toBeVisible();
  expect(deletes).toBe(1);
  await dialog.getByRole('button', { name: 'Cloud trash', exact: true }).click();
  await expect(dialog.getByText('Keep local.txt')).toBeVisible();
  await dialog.getByRole('button', { name: 'Restore cloud data', exact: true }).click();
  await expect(dialog.getByText('No recoverable cloud documents.')).toBeVisible();
  expect(restores).toBe(1);
  await dialog.getByRole('button', { name: 'Cloud documents', exact: true }).click();
  await expect(dialog.getByText('Keep local.txt')).toBeVisible();
});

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
