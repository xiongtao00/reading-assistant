import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/api/auth/get-session**', route => route.fulfill({ json: {
    user: { id: 'local-account-test', name: 'Reader', email: 'reader@example.test', emailVerified: true },
    session: { id: 'local-session', userId: 'local-account-test', expiresAt: '2099-01-01T00:00:00.000Z' },
  } }));
});

test('reading results download and restore without cloud requests after local draft loss', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', request => { if (request.url().includes('/api/reading/')) requests.push(request.url()); });
  await page.goto('/en');
  await expect(page.getByTestId('reading-file').first()).toBeEnabled();
  await page.getByTestId('reading-file').first().setInputFiles({ name: 'backup.txt', mimeType: 'text/plain', buffer: Buffer.from('A private source passage for backup.') });
  await expect(page.getByRole('tab', { name: 'backup.txt', exact: true })).toBeVisible();
  await page.getByTestId('reading-paragraph').first().evaluate(element => {
    const range = document.createRange(); range.selectNodeContents(element.querySelector('p') || element);
    const selection = window.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
    element.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  await page.getByRole('menuitem', { name: 'Ask', exact: true }).click();
  await page.getByRole('textbox', { name: 'Your question', exact: true }).fill('Back up this private question');
  await expect(page.getByTestId('reading-save-state')).toHaveAttribute('data-status', 'local');
  await page.getByRole('button', { name: 'Reading settings', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'Reading settings' });
  const downloaded = page.waitForEvent('download');
  await settings.getByRole('button', { name: 'Export reading results', exact: true }).click();
  const download = await downloaded;
  const chunks: Buffer[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(Buffer.from(chunk));
  const backup = Buffer.concat(chunks);
  expect(JSON.parse(backup.toString()).document.state.cards).toHaveLength(1);
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith('reading-draft-v1:')) { localStorage.removeItem(key); sessionStorage.removeItem(key); }
      if (key.startsWith('reading-device-document-v1:')) {
        const value = JSON.parse(localStorage.getItem(key)!);
        value.document.state.cards = []; value.document.state.marks = [];
        localStorage.setItem(key, JSON.stringify(value));
      }
    }
  });
  await page.reload();
  await expect(page.getByRole('tab', { name: 'backup.txt', exact: true })).toBeVisible();
  await expect(page.getByTestId('reading-card')).toHaveCount(0);
  await page.getByRole('button', { name: 'Reading settings', exact: true }).click();
  await settings.getByLabel('Restore reading results', { exact: true }).setInputFiles({ name: download.suggestedFilename(), mimeType: 'application/json', buffer: backup });
  await expect(settings.getByRole('status')).toContainText('restored on this device');
  await settings.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Your question', exact: true })).toHaveValue('Back up this private question');
  expect(requests).toEqual([]);
});

test('default sync setting persists and affects future imports without changing existing files', async ({ page }) => {
  const bodies: Record<string, unknown>[] = [];
  await page.route('**/api/reading/documents', async route => {
    const body = route.request().postDataJSON(); bodies.push(body);
    await route.fulfill({ json: { document: { ...body, revision: 0 } } });
  });
  await page.route('**/api/reading/documents/*', async route => {
    const body = route.request().postDataJSON(); bodies.push(body);
    await route.fulfill({ json: { document: { revision: body.revision + 1, state: body.state }, persisted: true } });
  });
  await page.goto('/en');
  await expect(page.getByTestId('reading-file').first()).toBeEnabled();
  await page.getByTestId('reading-file').first().setInputFiles({ name: 'existing.txt', mimeType: 'text/plain', buffer: Buffer.from('Existing local file.') });
  await expect(page.getByRole('tab', { name: 'existing.txt', exact: true })).toBeVisible();
  await expect(page.getByTestId('reading-file').first()).toBeEnabled();
  await expect(page.getByTestId('reading-save-state').getByRole('combobox')).toHaveValue('local');
  await page.getByRole('button', { name: 'Reading settings', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'Reading settings' });
  await settings.getByLabel('Default sync for new files').selectOption('progress');
  await settings.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.getByTestId('reading-save-state').getByRole('combobox')).toHaveValue('local');
  expect(bodies).toEqual([]);
  await page.reload();
  await expect(page.getByRole('tab', { name: 'existing.txt', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Reading settings', exact: true }).click();
  await expect(settings.getByLabel('Default sync for new files')).toHaveValue('progress');
  await settings.getByRole('button', { name: 'Done', exact: true }).click();
  await page.getByTestId('reading-file').first().setInputFiles({ name: 'future.txt', mimeType: 'text/plain', buffer: Buffer.from('Future file with progress sync permission.') });
  await expect.poll(() => bodies.length).toBe(2);
  await expect(page.getByTestId('reading-save-state').getByRole('combobox')).toHaveValue('progress');
  await page.getByRole('tab', { name: 'existing.txt', exact: true }).click();
  await expect(page.getByTestId('reading-save-state').getByRole('combobox')).toHaveValue('local');
});

test('account file and card drafts survive reload without uploading reading data', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', request => { if (request.url().includes('/api/reading/')) requests.push(request.url()); });
  await page.goto('/en');
  await expect(page.getByTestId('reading-file').first()).toBeEnabled();
  await page.getByTestId('reading-file').first().setInputFiles({ name: 'private-account.txt', mimeType: 'text/plain', buffer: Buffer.from('A private passage stored only on this account device.') });
  await expect(page.getByRole('tab', { name: 'private-account.txt', exact: true })).toBeVisible();
  await page.getByTestId('reading-paragraph').first().evaluate(element => {
    const range = document.createRange(); range.selectNodeContents(element.querySelector('p') || element);
    const selection = window.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
    element.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  await page.getByRole('menuitem', { name: 'Ask', exact: true }).click();
  await page.getByRole('textbox', { name: 'Your question', exact: true }).fill('My private draft question');
  await expect(page.getByTestId('reading-save-state')).toHaveAttribute('data-status', 'local');
  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Your question', exact: true })).toHaveValue('My private draft question');
  expect(requests).toEqual([]);
});

test('progress sync sends metadata and results without the original or snapshot', async ({ page }) => {
  const bodies: Record<string, unknown>[] = [];
  let id = '';
  await page.route('**/api/reading/documents', async route => {
    const body = route.request().postDataJSON(); bodies.push(body); id = body.id;
    await route.fulfill({ json: { document: { ...body, revision: 0, state: { cards: [], currentPage: 1, scale: 1.25, syncMode: 'progress' } } } });
  });
  await page.route('**/api/reading/documents/*', async route => {
    const body = route.request().postDataJSON(); bodies.push(body);
    await route.fulfill({ json: { document: { id, revision: body.revision + 1, state: body.state }, persisted: true } });
  });
  await page.goto('/en');
  await expect(page.getByTestId('reading-file').first()).toBeEnabled();
  await page.getByTestId('reading-file').first().setInputFiles({ name: 'sync.txt', mimeType: 'text/plain', buffer: Buffer.from('Do not upload this full original body.') });
  await expect(page.getByRole('tab', { name: 'sync.txt', exact: true })).toBeVisible();
  await page.getByTestId('reading-save-state').getByRole('combobox').selectOption('progress');
  await expect.poll(() => bodies.length).toBe(2);
  await expect(page.getByTestId('reading-save-state')).toHaveAttribute('data-status', 'saved');
  expect(bodies).toHaveLength(2);
  expect(bodies[0].snapshot).toBeUndefined();
  expect(JSON.stringify(bodies)).not.toContain('Do not upload this full original body.');
});

test('an explicit keep-both conflict choice preserves local and remote marks', async ({ page }) => {
  await page.goto('/en');
  await expect(page.getByTestId('reading-file').first()).toBeEnabled();
  await page.getByTestId('reading-file').first().setInputFiles({ name: 'conflict.txt', mimeType: 'text/plain', buffer: Buffer.from('Local and remote selections belong to this original.') });
  await expect(page.getByRole('tab', { name: 'conflict.txt', exact: true })).toBeVisible();
  await expect(page.getByTestId('reading-save-state')).toHaveAttribute('data-status', 'local');
  const remote = await page.evaluate(() => {
    const key = Object.keys(localStorage).find(key => key.startsWith('reading-device-document-v1:'))!;
    const stored = JSON.parse(localStorage.getItem(key)!);
    const localMark = { id: crypto.randomUUID(), sourceText: 'Local', page: 1 };
    const remoteMark = { id: crypto.randomUUID(), sourceText: 'remote', page: 1 };
    stored.document.state.syncMode = 'progress';
    localStorage.setItem(key, JSON.stringify(stored));
    const draftKey = `reading-draft-v1:${stored.document.id}`;
    const draft = JSON.stringify({ baseRevision: -1, state: { ...stored.document.state, marks: [localMark] } });
    sessionStorage.setItem(draftKey, draft); localStorage.setItem(draftKey, draft);
    return { ...stored.document, revision: 5, state: { ...stored.document.state, marks: [remoteMark] } };
  });
  let saved: { revision: number; state: { marks: Array<{ sourceText: string }> } } | undefined;
  await page.route(`**/api/reading/documents/${remote.id}`, async route => {
    if (route.request().method() === 'GET') await route.fulfill({ json: { document: remote } });
    else {
      saved = route.request().postDataJSON();
      await route.fulfill({ json: { document: { ...remote, revision: 6, state: saved!.state } } });
    }
  });
  await page.reload();
  await expect(page.getByTestId('reading-save-state')).toHaveAttribute('data-status', 'conflict');
  await expect(page.getByText('items deleted on one device may reappear', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Keep both sets of results', exact: true }).click();
  await expect(page.getByTestId('reading-save-state')).toHaveAttribute('data-status', 'saved');
  expect(saved?.revision).toBe(5);
  expect(saved?.state.marks.map(mark => mark.sourceText)).toEqual(['remote', 'Local']);
});

test('changed local content creates a version with reviewed citations and keeps the previous original', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', request => { if (request.url().includes('/api/reading/')) requests.push(request.url()); });
  await page.goto('/en');
  await expect(page.getByTestId('reading-file').first()).toBeEnabled();
  const quotation = 'A quotation that survives the content update.';
  await page.getByTestId('reading-file').first().setInputFiles({ name: 'original.txt', mimeType: 'text/plain', buffer: Buffer.from(quotation) });
  await expect(page.getByTestId('reading-paragraph').first()).toBeVisible();
  await page.getByTestId('reading-paragraph').first().evaluate(element => {
    const range = document.createRange(); range.selectNodeContents(element.querySelector('p') || element);
    const selection = window.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
    element.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  await page.getByRole('menuitem', { name: 'Ask', exact: true }).click();
  await page.getByRole('textbox', { name: 'Your question', exact: true }).fill('A question from the previous version');
  await expect(page.getByTestId('reading-save-state')).toHaveAttribute('data-status', 'local');
  await page.getByRole('button', { name: 'Reading settings', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'Reading settings' });
  await settings.getByRole('combobox').selectOption('progress');
  await settings.getByLabel('Import a new content version', { exact: true }).setInputFiles({ name: 'revised.txt', mimeType: 'text/plain', buffer: Buffer.from(`A new introductory paragraph.\n\n${quotation}`) });
  const preview = page.getByRole('dialog', { name: 'Review quotation relocation', exact: true });
  await expect(preview).toBeVisible();
  await expect(preview.getByText('Unique exact match')).toBeVisible();
  await expect(preview.getByRole('checkbox')).toBeChecked();
  await page.screenshot({ path: '/tmp/reading-version-preview.png', fullPage: true });
  expect((await preview.getByRole('checkbox').boundingBox())!.width).toBeLessThan(30);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: '/tmp/reading-version-preview-mobile.png', fullPage: true });
  expect(await preview.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await preview.getByRole('button', { name: 'Create local version', exact: true }).click();
  await expect(preview).not.toBeVisible();
  await expect(page.getByRole('tab', { name: 'revised.txt', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('textbox', { name: 'Your question', exact: true })).toHaveValue('A question from the previous version');
  await expect(page.getByTestId('reading-save-state')).toHaveAttribute('data-status', 'local');
  const records = await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('reading-device-document-v1:')).map(key => JSON.parse(localStorage.getItem(key)!).document));
  const old = records.find(record => record.title === 'original.txt'), revised = records.find(record => record.title === 'revised.txt');
  expect(revised.state.identity.documentId).toBe(old.state.identity.documentId);
  expect(revised.state.identity.contentVersionId).not.toBe(old.state.identity.contentVersionId);
  expect(revised.state.identity.previousRecordId).toBe(old.id);
  expect(revised.state.cards[0].sourceReference.snapshotId).not.toBe(old.state.cards[0].sourceReference.snapshotId);
  expect(revised.state.cards[0].page).toBe(2);
  await page.reload();
  await expect(page.getByRole('tab', { name: 'revised.txt', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('reading-paragraph')).toHaveCount(2);
  await page.getByRole('tab', { name: 'original.txt', exact: true }).click();
  await expect(page.getByTestId('reading-paragraph')).toHaveCount(1);
  await expect(page.getByRole('textbox', { name: 'Your question', exact: true })).toHaveValue('A question from the previous version');
  expect(requests).toEqual([]);
});

test('confirmed cloud association saves merged results and restores the adopted original offline', async ({ page }) => {
  await page.goto('/en');
  await page.getByTestId('reading-file').first().setInputFiles({ name: 'associate.txt', mimeType: 'text/plain', buffer: Buffer.from('This original belongs to both devices.') });
  await expect(page.getByTestId('reading-paragraph').first()).toBeVisible();
  await page.getByTestId('reading-paragraph').first().evaluate(element => {
    const range = document.createRange(); range.selectNodeContents(element.querySelector('p') || element);
    const selection = window.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
    element.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  await page.getByRole('menuitem', { name: 'Ask', exact: true }).click();
  await page.getByRole('textbox', { name: 'Your question', exact: true }).fill('Local question before association');
  await expect(page.getByTestId('reading-save-state')).toHaveAttribute('data-status', 'local');
  const candidate = await page.evaluate(() => {
    const key = Object.keys(localStorage).find(key => key.startsWith('reading-device-document-v1:'))!;
    const document = JSON.parse(localStorage.getItem(key)!).document;
    return { ...document, id: 'c'.repeat(64), import: undefined, state: { cards: [], currentPage: 1, scale: 1.25, syncMode: 'progress' } };
  });
  let registrations = 0;
  const saves: Array<{ revision: number; state: { cards: Array<{ question: string; sourceReference?: { snapshotId: string } }> } }> = [];
  await page.route('**/api/reading/documents', route => ++registrations === 1
    ? route.fulfill({ status: 409, json: { code: 'association_required', candidate } })
    : route.fulfill({ json: { document: candidate } }));
  await page.route(`**/api/reading/documents/${candidate.id}`, async route => {
    const saved = route.request().postDataJSON(); saves.push(saved);
    await route.fulfill({ json: { document: { ...candidate, state: saved.state, revision: saves.length } } });
  });
  await page.getByTestId('reading-save-state').getByRole('combobox').selectOption('progress');
  await expect(page.getByRole('button', { name: 'Associate with this cloud document', exact: true })).toBeVisible();
  expect(saves).toHaveLength(0);
  await page.getByRole('button', { name: 'Associate with this cloud document', exact: true }).click();
  await expect(page.getByTestId('reading-save-state')).toHaveAttribute('data-status', 'saved');
  expect(saves[0].state.cards[0].question).toBe('Local question before association');
  await page.getByRole('textbox', { name: 'Your question', exact: true }).fill('Edit after association');
  await page.getByRole('textbox', { name: 'Your question', exact: true }).blur();
  await expect.poll(() => saves.at(-1)?.state.cards[0].question).toBe('Edit after association');
  const stored = await page.evaluate(id => JSON.parse(localStorage.getItem(`reading-device-document-v1:local-account-test:${id}`)!), candidate.id);
  expect(stored.snapshot.documentId).toBe(candidate.id);
  expect(stored.document.state.cards[0].sourceReference.snapshotId).toBe(stored.snapshot.snapshotId);
  await page.route('**/api/reading/**', route => route.abort());
  await page.reload();
  await expect(page.getByRole('tab', { name: 'associate.txt', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Your question', exact: true })).toHaveValue('Edit after association');
});

test('cloud removal retains the local original and draft until sync is explicitly enabled again', async ({ page }) => {
  let removed = true, registrations = 0, saves = 0;
  let document: Record<string, unknown>;
  await page.route('**/api/reading/documents', async route => {
    registrations++;
    const body = route.request().postDataJSON();
    document = { ...body, revision: 0, state: { cards: [], currentPage: 1, scale: 1.25, syncMode: 'progress' } };
    await route.fulfill({ json: { document } });
  });
  await page.route('**/api/reading/documents/*', async route => {
    saves++;
    if (removed) await route.fulfill({ status: 404, json: { code: 'not_found' } });
    else {
      const body = route.request().postDataJSON();
      await route.fulfill({ json: { document: { ...document, state: body.state, revision: body.revision + 1 } } });
    }
  });
  await page.goto('/en');
  await page.getByTestId('reading-file').first().setInputFiles({ name: 'retained.txt', mimeType: 'text/plain', buffer: Buffer.from('The original remains on this device after cloud removal.') });
  await page.getByTestId('reading-paragraph').first().evaluate(element => {
    const range = document.createRange(); range.selectNodeContents(element.querySelector('p') || element);
    const selection = window.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
    element.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  await page.getByRole('menuitem', { name: 'Ask', exact: true }).click();
  await page.getByRole('textbox', { name: 'Your question', exact: true }).fill('Keep this draft after cloud deletion');
  const saveState = page.getByTestId('reading-save-state');
  await saveState.getByRole('combobox').selectOption('progress');
  await expect(saveState.getByText('Cloud access to this document is unavailable.', { exact: false })).toBeVisible();
  await expect(saveState).toHaveAttribute('data-status', 'local');
  await expect(saveState.getByRole('combobox')).toHaveValue('local');
  expect(registrations).toBe(1); expect(saves).toBe(1);
  removed = false;
  await page.getByRole('textbox', { name: 'Your question', exact: true }).fill('A newer local draft after deletion');
  await page.getByRole('textbox', { name: 'Your question', exact: true }).blur();
  await page.reload();
  await expect(page.getByRole('tab', { name: 'retained.txt', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Your question', exact: true })).toHaveValue('A newer local draft after deletion');
  await expect(saveState.getByRole('combobox')).toHaveValue('local');
  expect(registrations).toBe(1); expect(saves).toBe(1);
  await saveState.getByRole('combobox').selectOption('progress');
  await expect(saveState).toHaveAttribute('data-status', 'saved');
  expect(registrations).toBe(2); expect(saves).toBe(2);
});
