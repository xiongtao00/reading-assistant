import { test, expect, type Page } from '@playwright/test';
import { zipSync, unzipSync, strToU8 } from 'fflate';
import { readingEpub } from '../fixtures/reading-text';

async function upload(page: Page, file: { name: string; mimeType: string; buffer: Buffer }) {
  await expect(page.getByTestId('reading-file').first()).toBeEnabled();
  const response = page.waitForResponse(value => value.url().endsWith('/api/reading/parse'));
  await page.getByTestId('reading-file').first().setInputFiles(file);
  const parsed = await response; expect(parsed.ok()).toBeTruthy(); return parsed.json();
}
function tableEpub() {
  const files = unzipSync(readingEpub(`Import tables ${Date.now()}`));
  files['OPS/chapter-one.xhtml'] = strToU8('<html><body><h1>Table reading</h1><table><tbody><tr><th colspan="2">Learning methods</th></tr><tr><td rowspan="2">Active recall</td><td>Explain the passage in your own words and check the evidence.</td></tr><tr><td>Return to the source and review the evidence.</td></tr></tbody></table><p>The paragraph after this table keeps its previous locator.</p></body></html>');
  return Buffer.from(zipSync(files));
}

test('table import retains row locators, spans, versioned citations and answers after refresh', async ({ page }) => {
  await page.route('**/api/reading/questions', route => route.fulfill({ json: { questions: [{ question: 'How do you check understanding?', referenceAnswer: 'Explain the evidence.' }] } }));
  await page.goto('/en');
  const imported = await upload(page, { name: 'table.epub', mimeType: 'application/epub+zip', buffer: tableEpub() });
  expect(imported.snapshot.modelVersion).toBe(1);
  expect(imported.snapshot.parser).toEqual({ id: 'reading-epub', version: '1' });
  expect(imported.snapshot.source).toMatchObject({ kind: 'file', name: 'table.epub', format: 'epub' });
  await expect(page.locator('.text-reader-table th')).toHaveAttribute('colspan', '2');
  await expect(page.locator('.text-reader-table td').first()).toHaveAttribute('rowspan', '2');
  await expect(page.locator('[data-paragraph="5"]')).toContainText('paragraph after this table');
  const row = page.locator('[data-paragraph="3"]');
  await row.evaluate(element => {
    const range = document.createRange(); range.selectNodeContents(element);
    const selection = window.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
    element.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  await page.getByTestId('reading-quiz-action').waitFor();
  // Real DOM controls discovered during the browser walkthrough.
  await page.getByTestId('reading-quiz-action').click();
  const card = page.getByTestId('reading-card'); await expect(card).toHaveCount(1);
  await card.locator('textarea').fill('My preserved answer');
  await expect(page.getByTestId('reading-save-state')).toHaveAttribute('data-status', 'saved');
  const saved = await (await page.request.get(`/api/reading/documents/${imported.document.id}?snapshot=1`)).json();
  expect(saved.document.state.cards[0].sourceReference).toEqual({ snapshotId: imported.snapshot.snapshotId, locator: { kind: 'block', blockId: 'p-3', paragraph: 3, href: 'OPS/chapter-one.xhtml' } });
  expect(saved.snapshot).toEqual(imported.snapshot);
  await page.reload();
  await expect(card.locator('textarea')).toHaveValue('My preserved answer');
  await expect(page.locator('.text-reader-table tr')).toHaveCount(3);
});

test('reimport preserves snapshots and legacy cards; snapshot access and citations are owner scoped', async ({ page, browser }) => {
  await page.goto('/en');
  const file = { name: 'version.txt', mimeType: 'text/plain', buffer: Buffer.from(`Persistent import ${Date.now()}\n\nA second paragraph for compatibility.`) };
  const first = await upload(page, file);
  const legacy = { id: crypto.randomUUID(), createdAt: new Date().toISOString(), question: 'Legacy question', sourceText: 'Old source', referenceAnswer: 'Old reference', page: 2, top: 0, answer: 'Legacy answer', submitted: false, showReference: false, favorite: true, closed: false };
  const state = { ...first.document.state, cards: [legacy], currentPage: 2 };
  expect((await page.request.put(`/api/reading/documents/${first.document.id}`, { data: { revision: 0, state } })).ok()).toBeTruthy();
  const renamed = await upload(page, { ...file, name: 'renamed.txt' });
  expect(renamed.snapshot).toEqual(first.snapshot);
  expect(renamed.document.state.cards[0]).toEqual(legacy);
  const invalid = await page.request.put(`/api/reading/documents/${first.document.id}`, { data: { revision: 1, state: { ...state, cards: [{ ...legacy, sourceReference: { snapshotId: 'f'.repeat(64), locator: { kind: 'block', blockId: 'p-2', paragraph: 2 } } }] } } });
  expect(invalid.status()).toBe(400); expect((await invalid.json()).code).toBe('invalid_reference');
  const other = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  const denied = await other.request.get(`/api/reading/documents/${first.document.id}?snapshot=1`);
  expect(denied.status()).toBe(404); await other.close();
  await page.reload(); await expect(page.getByTestId('reading-card').locator('textarea')).toHaveValue('Legacy answer');
});
