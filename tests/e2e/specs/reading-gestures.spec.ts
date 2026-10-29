import { readingDocx } from '../fixtures/reading-docx';
import { test, expect } from '@playwright/test';
import { readingEpub, readingMarkdown, readingTxt } from '../fixtures/reading-text';
import { readingIllustration } from '../fixtures/reading-images';

for (const format of ['epub', 'markdown', 'txt', 'docx'] as const) {
  test(`${format}: zoom gestures affect only the reader and survive refresh`, async ({ page }) => {
    await page.route('https://example.invalid/tracker.png', route => route.fulfill({ contentType: 'image/svg+xml', body: readingIllustration }));
    await page.goto('/zh-CN');
    const title = `Gestures ${format} ${Date.now()}`;
    const buffer = format === 'docx' ? readingDocx(title) : format === 'epub' ? readingEpub(title) : format === 'markdown' ? readingMarkdown(title) : readingTxt(title);
    await expect(page.getByTestId('reading-file').first()).toBeEnabled();
    await page.getByTestId('reading-file').first().setInputFiles({ name: `gestures.${format === 'markdown' ? 'md' : format}`, mimeType: 'application/octet-stream', buffer });
    const reader = page.locator('.text-reader-scroll');
    await expect(reader).toBeVisible();
    await expect(page.locator('.text-reader-toolbar')).toHaveCount(0);
    await expect.poll(() => page.locator('.text-reader-document').evaluate(node => Number(getComputedStyle(node).zoom))).toBeCloseTo(1.0, 2);
    const boxes = () => page.locator('.simple-header, .qa-pane, .text-reader-toolbar, .text-reader-scroll').evaluateAll(elements => elements.map(element => {
      const rect = element.getBoundingClientRect(); return { width: rect.width, height: rect.height };
    }));
    const before = await boxes();
    const pixelRatio = await page.evaluate(() => devicePixelRatio);
    const bounds = (await reader.boundingBox())!;
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + Math.min(bounds.height / 2, 200));
    await page.keyboard.down('Control'); await page.mouse.wheel(0, -100); await page.keyboard.up('Control');
    await expect.poll(() => page.locator('.text-reader-document').evaluate(node => parseFloat(getComputedStyle(node).fontSize) * Number(getComputedStyle(node).zoom))).toBeGreaterThan(18);
    expect(await page.evaluate(() => visualViewport!.scale)).toBe(1);
    expect(await page.evaluate(() => devicePixelRatio)).toBe(pixelRatio);
    expect(await boxes()).toEqual(before);

    const rapid = await reader.evaluate(root => Array.from({ length: 30 }, () => {
      const event = new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, bubbles: true, cancelable: true }); root.dispatchEvent(event); return event.defaultPrevented;
    }));
    expect(rapid.every(Boolean)).toBe(true);
    await expect.poll(() => page.locator('.text-reader-document').evaluate(node => Number(getComputedStyle(node).zoom))).toBeCloseTo(2.0, 2);
    const limit = await reader.evaluate(root => { const event = new WheelEvent('wheel', { deltaY: -1000, ctrlKey: true, bubbles: true, cancelable: true }); root.dispatchEvent(event); return event.defaultPrevented; });
    expect(limit).toBe(true);
    await expect.poll(() => page.locator('.text-reader-document').evaluate(node => Number(getComputedStyle(node).zoom))).toBeCloseTo(2.0, 2);

    const touch = await reader.evaluate(root => {
      const send = (name: string, positions: number[]) => {
        const touches = positions.map((x, identifier) => new Touch({ identifier, target: root, clientX: x, clientY: 100 }));
        const event = new TouchEvent(name, { touches, bubbles: true, cancelable: true }); root.dispatchEvent(event); return event.defaultPrevented;
      };
      const single = send('touchstart', [100]);
      return { single, two: [send('touchstart', [100, 200]), send('touchmove', [100, 150]), send('touchcancel', [])] };
    });
    expect(touch.single).toBe(false); expect(touch.two.every(Boolean)).toBe(true);
    await expect.poll(() => page.locator('.text-reader-document').evaluate(node => Number(getComputedStyle(node).zoom))).toBeCloseTo(1.0, 2);
    const safari = await reader.evaluate(root => ['gesturestart', 'gesturechange', 'gestureend'].map(name => {
      const event = new Event(name, { bubbles: true, cancelable: true }); Object.defineProperty(event, 'scale', { value: name === 'gesturestart' ? 1 : 1.5 }); root.dispatchEvent(event); return event.defaultPrevented;
    }));
    expect(safari.every(Boolean)).toBe(true);
    await expect.poll(() => page.locator('.text-reader-document').evaluate(node => Number(getComputedStyle(node).zoom))).toBeCloseTo(1.5, 2);

    const minimum = await reader.evaluate(root => Array.from({ length: 30 }, () => {
      const event = new WheelEvent('wheel', { deltaY: 100, ctrlKey: true, bubbles: true, cancelable: true }); root.dispatchEvent(event); return event.defaultPrevented;
    }));
    expect(minimum.every(Boolean)).toBe(true);
    await expect.poll(() => page.locator('.text-reader-document').evaluate(node => Number(getComputedStyle(node).zoom))).toBeCloseTo(0.6, 2);
    const ordinary = await reader.evaluate(root => { const event = new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true }); root.dispatchEvent(event); return event.defaultPrevented; });
    const outside = await page.locator('.qa-pane').evaluate(root => { const event = new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, bubbles: true, cancelable: true }); root.dispatchEvent(event); return event.defaultPrevented; });
    expect(ordinary).toBe(false); expect(outside).toBe(false);
    expect(await boxes()).toEqual(before);
    expect(await page.evaluate(() => visualViewport!.scale)).toBe(1);

    await reader.evaluate(root => {
      for (const name of ['gesturestart', 'gesturechange', 'gestureend']) {
        const event = new Event(name, { bubbles: true, cancelable: true }); Object.defineProperty(event, 'scale', { value: name === 'gesturestart' ? 1 : 2 }); root.dispatchEvent(event);
      }
    });
    await expect.poll(() => page.locator('.text-reader-document').evaluate(node => Number(getComputedStyle(node).zoom))).toBeCloseTo(1.2, 2);
    await expect(page.getByTestId('reading-save-state')).toHaveAttribute('data-status', 'saved');
    await page.reload();
    await expect.poll(() => page.locator('.text-reader-document').evaluate(node => Number(getComputedStyle(node).zoom))).toBeCloseTo(1.2, 2);
    const oldRoot = (await page.locator('.text-reader-scroll').elementHandle())!;
    await page.getByRole('tab', { selected: true }).locator('..').getByRole('button').click();
    await expect(page.locator('.pdf-empty')).toBeVisible();
    await expect.poll(() => oldRoot.evaluate(root => { const event = new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, bubbles: true, cancelable: true }); root.dispatchEvent(event); return event.defaultPrevented; })).toBe(false);
  });
}

for (const format of ['epub', 'markdown', 'txt', 'docx'] as const) {
  test(`${format}: pointer content stays fixed through zoom in and out`, async ({ page }) => {
    await page.route('https://example.invalid/tracker.png', route => route.fulfill({ contentType: 'image/svg+xml', body: readingIllustration }));
    await page.goto('/zh-CN');
    const title = `Anchor ${format} ${Date.now()}`;
    const buffer = format === 'docx' ? readingDocx(title) : format === 'epub' ? readingEpub(title) : format === 'markdown' ? readingMarkdown(title) : readingTxt(title);
    await expect(page.getByTestId('reading-file').first()).toBeEnabled();
    await page.getByTestId('reading-file').first().setInputFiles({ name: `anchor.${format === 'markdown' ? 'md' : format}`, mimeType: 'application/octet-stream', buffer });
    const reader = page.locator('.text-reader-scroll'); await expect(reader).toBeVisible();
    // Capture a real content point away from the scroll boundaries, then measure both axes.
    const deltas = await reader.evaluate(async root => {
      root.scrollTop = 500; await new Promise(requestAnimationFrame);
      const edge = root.getBoundingClientRect();
      const block = [...root.querySelectorAll<HTMLElement>('[data-paragraph]')].find(block => { const b = block.getBoundingClientRect(); return b.top > edge.top + 40 && b.bottom < edge.bottom - 40; })!;
      const original = block.getBoundingClientRect(), x = original.left + original.width * .65, y = original.top + original.height * .4;
      const deltas: number[] = [];
      for (const deltaY of [-120, 120]) {
        root.dispatchEvent(new WheelEvent('wheel', { deltaY, clientX: x, clientY: y, ctrlKey: true, bubbles: true, cancelable: true }));
        await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame);
        const next = block.getBoundingClientRect(); deltas.push(Math.abs(next.left + next.width * .65 - x), Math.abs(next.top + next.height * .4 - y));
      }
      return deltas;
    });
    for (const delta of deltas) expect(delta).toBeLessThan(2);
    expect(await page.evaluate(() => visualViewport!.scale)).toBe(1);
  });
}
