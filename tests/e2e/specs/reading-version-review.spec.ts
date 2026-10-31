import { test, expect, type Locator, type Page } from '@playwright/test';
import { readingPdf } from '../fixtures/reading-pdf';

const accountId = 'version-review-account';
test.beforeEach(async ({ page }) => {
  await page.route('**/api/auth/get-session**', route => route.fulfill({ json: {
    user: { id: accountId, name: 'Reader', email: 'reader@example.test', emailVerified: true },
    session: { id: 'version-review-session', userId: accountId, expiresAt: '2099-01-01T00:00:00.000Z' },
  } }));
});
async function selectText(region: Locator) {
  await expect(region).toBeVisible();
  await region.evaluate(element => {
    const range = document.createRange(); range.selectNodeContents(element.querySelector('p') || element);
    const selection = window.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
    element.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
}
async function draftQuestion(page: Page) {
  await page.getByRole('menuitem', { name: 'Ask', exact: true }).click();
  await page.getByRole('textbox', { name: 'Your question', exact: true }).fill('Preserve the previous question');
  await expect(page.getByTestId('reading-save-state')).toHaveAttribute('data-status', 'local');
}
async function storedDocument(page: Page) {
  const id = await page.getByTestId('reading-save-state').getAttribute('data-document-id');
  return page.evaluate(({ id, accountId }) => JSON.parse(localStorage.getItem(`reading-device-document-v1:${accountId}:${id}`)!), { id, accountId });
}

test('manually reattaches a changed passage and restores its provenance without uploading it', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', request => { if (request.url().includes('/api/reading/')) requests.push(request.url()); });
  await page.goto('/en');
  await page.getByTestId('reading-file').first().setInputFiles({ name: 'previous.txt', mimeType: 'text/plain', buffer: Buffer.from('The old quotation has been rewritten.') });
  await selectText(page.getByTestId('reading-paragraph').first());
  await draftQuestion(page);
  const old = await storedDocument(page);
  await page.getByRole('button', { name: 'Reading settings', exact: true }).click();
  await page.getByLabel('Import a new content version', { exact: true }).setInputFiles({ name: 'revised.txt', mimeType: 'text/plain', buffer: Buffer.from('A new introduction.\n\nA revised quotation for manual review.') });
  const dialog = page.getByRole('dialog', { name: 'Review quotation relocation', exact: true });
  await expect(dialog.getByRole('checkbox')).toBeDisabled();
  await dialog.getByRole('button', { name: 'Select a new passage', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Confirm this passage', exact: true })).toBeDisabled();
  await selectText(dialog.getByTestId('reading-paragraph').nth(1));
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(dialog.getByRole('button', { name: 'Confirm this passage', exact: true })).toBeEnabled();
  expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await dialog.getByRole('button', { name: 'Confirm this passage', exact: true }).click();
  await expect(dialog.getByText('New passage confirmed manually', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('checkbox')).toBeChecked();
  await dialog.getByRole('button', { name: 'Create local version', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Your question', exact: true })).toHaveValue('Preserve the previous question');
  const current = await storedDocument(page);
  expect(current.document.state.cards[0]).toMatchObject({ sourceText: 'A revised quotation for manual review.', page: 2, sourceReference: { snapshotId: current.snapshot.snapshotId }, relocatedFrom: { recordId: old.document.id, resultId: old.document.state.cards[0].id, sourceText: 'The old quotation has been rewritten.', method: 'manual' } });
  await page.getByText('Copied from the previous version', { exact: true }).click();
  await expect(page.getByText('The question and saved answers were retained from the previous passage. Review them against the new passage.', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('tab', { name: 'revised.txt', exact: true })).toHaveAttribute('aria-selected', 'true');
  expect((await storedDocument(page)).document.state.cards[0].relocatedFrom).toEqual(current.document.state.cards[0].relocatedFrom);
  await page.getByRole('tab', { name: 'previous.txt', exact: true }).click();
  expect((await storedDocument(page)).document.state.cards[0].sourceText).toBe('The old quotation has been rewritten.');
  expect(requests).toEqual([]);
});

test('PDF review uses a newly selected page and keeps the previous PDF reference', async ({ page }) => {
  await page.goto('/en');
  await page.getByTestId('reading-file').first().setInputFiles({ name: 'previous.pdf', mimeType: 'application/pdf', buffer: readingPdf('Old edition', 1) });
  await selectText(page.locator('.pdf-text-layer').first());
  await draftQuestion(page);
  const old = await storedDocument(page);
  await page.getByRole('button', { name: 'Reading settings', exact: true }).click();
  await page.getByLabel('Import a new content version', { exact: true }).setInputFiles({ name: 'revised.pdf', mimeType: 'application/pdf', buffer: readingPdf('Revised edition', 2) });
  const dialog = page.getByRole('dialog', { name: 'Review quotation relocation', exact: true });
  await expect(dialog.getByRole('checkbox')).toBeDisabled();
  await dialog.getByRole('button', { name: 'Select a new passage', exact: true }).click();
  const secondPage = dialog.locator('.pdf-page[data-page="2"]');
  await secondPage.scrollIntoViewIfNeeded();
  await secondPage.locator('.pdf-text-layer span').first().scrollIntoViewIfNeeded();
  await selectText(secondPage.locator('.pdf-text-layer'));
  await page.screenshot({ path: '/tmp/reading-pdf-version-review.png', fullPage: true });
  await dialog.getByRole('button', { name: 'Confirm this passage', exact: true }).click();
  await expect(dialog.getByText('New passage confirmed manually', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Create local version', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  const current = await storedDocument(page);
  expect(current.document.state.cards[0].sourceText).toContain('Revised edition page 2');
  expect(current.document.state.cards[0]).toMatchObject({ page: 2, sourceReference: { snapshotId: current.snapshot.snapshotId, locator: { kind: 'page', page: 2 } }, relocatedFrom: { recordId: old.document.id, snapshotId: old.snapshot.snapshotId, method: 'manual' } });
  expect(current.document.state.cards[0].sourceReference.snapshotId).not.toBe(old.snapshot.snapshotId);
  await page.getByRole('tab', { name: 'previous.pdf', exact: true }).click();
  expect((await storedDocument(page)).document.state.cards[0].sourceReference).toEqual(old.document.state.cards[0].sourceReference);
});

test('cancelling a manual review discards the replacement and keeps the original results', async ({ page }) => {
  await page.goto('/en');
  await page.getByTestId('reading-file').first().setInputFiles({ name: 'original.txt', mimeType: 'text/plain', buffer: Buffer.from('An unchanged original remains safe.') });
  await selectText(page.getByTestId('reading-paragraph').first());
  await draftQuestion(page);
  const old = await storedDocument(page);
  await page.getByRole('button', { name: 'Reading settings', exact: true }).click();
  await page.getByLabel('Import a new content version', { exact: true }).setInputFiles({ name: 'cancelled.txt', mimeType: 'text/plain', buffer: Buffer.from('A replacement that will be cancelled.') });
  const dialog = page.getByRole('dialog', { name: 'Review quotation relocation', exact: true });
  await dialog.getByRole('button', { name: 'Select a new passage', exact: true }).click();
  await selectText(dialog.getByTestId('reading-paragraph').first());
  await dialog.getByRole('button', { name: 'Confirm this passage', exact: true }).click();
  await dialog.getByRole('button', { name: 'Cancel version import', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole('tab')).toHaveCount(1);
  expect((await storedDocument(page)).document).toEqual(old.document);
  await page.reload();
  await expect(page.getByRole('tab', { name: 'original.txt', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Your question', exact: true })).toHaveValue('Preserve the previous question');
});
